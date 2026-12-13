import '../ai/ai_provider.dart';
import '../ai/ai_settings.dart';
import '../ai/receipt_ai_client.dart';
import '../sheets/sheets_gateway.dart';
import '../transactions/transaction.dart';
import 'receipt_batch_progress_store.dart';
import 'receipt_image_store.dart';
import 'prepare_receipt_transaction.dart';

class ReceiptImportService {
  const ReceiptImportService({
    required this.clients,
    required this.images,
    required this.progress,
    required this.settings,
    required this.sheets,
  });

  final Map<AiProvider, ReceiptAiClient> clients;
  final ReceiptImageStore images;
  final ReceiptBatchProgressStore progress;
  final AiSettingsStore settings;
  final SheetsGateway sheets;

  Future<ReceiptImageSelection> pick(ReceiptImageSource source) async {
    final current = await settings.read();
    if (!current.hasKey || !current.isVerified) {
      throw const AiNotConfigured();
    }
    final selection = await images.pick(source);
    if (!selection.cancelled) await progress.begin(selection.batchId!);
    return selection;
  }

  Future<Map<String, dynamic>> process({
    required String batchId,
    required String imageId,
    required String accountId,
    required String holdingId,
  }) async {
    try {
      final image = images.requireImage(batchId: batchId, imageId: imageId);
      final current = await settings.read();
      final apiKey = await settings.readApiKey(current.provider);
      if (!current.isVerified || apiKey == null) {
        throw const AiNotConfigured();
      }
      final client = clients[current.provider];
      if (client == null) throw const AiNotConfigured();
      final extraction = await client.extractReceipt(
        apiKey: apiKey,
        model: current.model,
        image: image,
      );
      if (images.isCancelled(batchId)) {
        return const ReceiptImportOutcome.cancelled().toJson();
      }
      final prepared = prepareReceiptTransaction(extraction: extraction);
      final holding = (await sheets.listHoldings())
          .where(
            (item) =>
                item['holding_id'] == holdingId &&
                item['account_id'] == accountId &&
                item['archived'] != 'TRUE',
          )
          .firstOrNull;
      if (holding == null) {
        throw const FormatException(
          'Choose an active holding for this account.',
        );
      }
      final original = prepared.transaction;
      final input = TransactionInput(
        date: original.date,
        time: original.time,
        type: original.type,
        category: original.category,
        tag: original.tag,
        amount: original.amount,
        note: original.note,
        destination: original.destination,
        transactionNumber: original.transactionNumber,
        source: original.source,
        dateInferred: original.dateInferred,
        groupId: original.groupId,
        direction: 'REMOVE',
        accountId: accountId,
        holdingId: holdingId,
        qty: original.amount,
        unitPrice: 1,
        priceCurrency: holding['price_currency'],
        evidenceUrl: original.evidenceUrl,
        merchant: original.destination,
      );
      final result = await sheets.createReceiptTransaction(input);
      await images.removeImage(batchId: batchId, imageId: imageId);
      final duplicate = result.duplicate;
      if (duplicate != null) {
        return ReceiptImportOutcome.duplicate(
          transaction: duplicate,
          warnings: prepared.warnings,
        ).toJson();
      }
      await progress.recordAdded(batchId);
      return ReceiptImportOutcome.added(
        transaction: result.record!,
        warnings: prepared.warnings,
      ).toJson();
    } on ReceiptBatchCancelled {
      return const ReceiptImportOutcome.cancelled().toJson();
    } on AiRequestError catch (error) {
      return ReceiptImportOutcome.failed(
        message: error.thaiMessage,
        requestId: error.requestId,
      ).toJson();
    } on AiNetworkError catch (error) {
      return ReceiptImportOutcome.failed(message: error.message).toJson();
    } on AiInvalidImage {
      return const ReceiptImportOutcome.failed(
        message: 'รองรับเฉพาะรูป JPG, PNG, WEBP หรือ GIF',
      ).toJson();
    } on AiInvalidResponse catch (error) {
      return ReceiptImportOutcome.failed(
        message: '${error.provider.displayName} ส่งข้อมูลใบเสร็จที่อ่านไม่ได้',
        requestId: error.requestId,
      ).toJson();
    } on ReceiptDataInvalid catch (error) {
      return ReceiptImportOutcome.failed(message: error.message).toJson();
    } catch (_) {
      return const ReceiptImportOutcome.failed(
        message: 'เพิ่มรายการจากใบเสร็จไม่ได้',
      ).toJson();
    }
  }

  void cancel(String batchId) => images.cancel(batchId);

  Future<void> discard(String batchId) async {
    await images.discard(batchId);
    await progress.finish(batchId);
  }
}

class ReceiptImportOutcome {
  const ReceiptImportOutcome._({
    required this.status,
    this.message,
    this.requestId,
    this.transaction,
    this.warnings = const [],
  });

  const ReceiptImportOutcome.added({
    required TransactionRecord transaction,
    required List<String> warnings,
  }) : this._(status: 'added', transaction: transaction, warnings: warnings);

  const ReceiptImportOutcome.duplicate({
    required TransactionRecord transaction,
    required List<String> warnings,
  }) : this._(
         status: 'duplicate',
         transaction: transaction,
         warnings: warnings,
       );

  const ReceiptImportOutcome.failed({
    required String message,
    String? requestId,
  }) : this._(status: 'failed', message: message, requestId: requestId);

  const ReceiptImportOutcome.cancelled() : this._(status: 'cancelled');

  final String? message;
  final String? requestId;
  final String status;
  final TransactionRecord? transaction;
  final List<String> warnings;

  Map<String, dynamic> toJson() => {
    'status': status,
    if (message != null) 'message': message,
    if (requestId != null) 'requestId': requestId,
    if (transaction != null) 'transaction': transaction!.toJson(),
    'warnings': warnings,
  };
}

class AiNotConfigured implements Exception {
  const AiNotConfigured();
}
