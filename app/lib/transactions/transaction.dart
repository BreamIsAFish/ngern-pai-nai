import '../text/is_within_character_limit.dart';

enum TransactionType {
  income,
  expense,
  transfer;

  static TransactionType parse(String value) {
    return switch (value) {
      'income' => TransactionType.income,
      'expense' => TransactionType.expense,
      'transfer' => TransactionType.transfer,
      _ => throw const FormatException('Unsupported transaction type.'),
    };
  }
}

enum TransactionSource {
  manual,
  receiptAi;

  static TransactionSource parse(String value) {
    return switch (value) {
      'manual' => TransactionSource.manual,
      'receipt_ai' => TransactionSource.receiptAi,
      _ => throw const FormatException('Unsupported transaction source.'),
    };
  }

  String get sheetValue => switch (this) {
    TransactionSource.manual => 'manual',
    TransactionSource.receiptAi => 'receipt_ai',
  };
}

class TransactionInput {
  const TransactionInput({
    required this.date,
    required this.time,
    required this.type,
    required this.category,
    required this.tag,
    required this.amount,
    required this.note,
    required this.destination,
    this.transactionNumber,
    this.source = TransactionSource.manual,
    this.dateInferred = false,
    this.groupId,
    this.direction,
    this.accountId,
    this.holdingId,
    this.qty,
    this.unitPrice,
    this.priceCurrency,
    this.evidenceUrl,
    this.costLabel,
    this.merchant,
  });

  factory TransactionInput.fromJson(Map<String, dynamic> json) {
    final date = (json['date'] as String? ?? '').trim();
    final time = (json['time'] as String? ?? '').trim();
    final instant = DateTime.tryParse('${date}T${time}Z');
    final amount = (json['amount'] as num?)?.toDouble();
    final category = _nullableString(json['category']);
    final note = (json['note'] as String? ?? '').trim();
    final type = TransactionType.parse(json['type'] as String? ?? '');
    final source = TransactionSource.parse(
      json['source'] as String? ?? 'manual',
    );
    final isLedgerLeg =
        _nullableString(json['groupId']) != null &&
        (json['direction'] == 'ADD' || json['direction'] == 'REMOVE');
    if (instant == null ||
        !instant.isUtc ||
        instant.isAfter(DateTime.now().toUtc()) ||
        amount == null ||
        amount <= 0 ||
        (type != TransactionType.transfer &&
            source == TransactionSource.manual &&
            category == null &&
            !isLedgerLeg) ||
        !isWithinCharacterLimit(value: note, limit: 160)) {
      throw const FormatException('Invalid transaction fields.');
    }

    return TransactionInput(
      date: _dateOnly(instant),
      time: _timeOnly(instant),
      type: type,
      category: isLedgerLeg
          ? category
          : type == TransactionType.transfer
          ? 'Transfer'
          : category,
      tag: _nullableString(json['tag']),
      amount: amount,
      note: note,
      destination: _nullableString(json['destination']),
      transactionNumber: _nullableString(json['transactionNumber']),
      source: source,
      dateInferred: json['dateInferred'] == true,
      groupId: _nullableString(json['groupId']),
      direction: json['direction'] == 'ADD' || json['direction'] == 'REMOVE'
          ? json['direction'] as String
          : null,
      accountId: _nullableString(json['accountId']),
      holdingId: _nullableString(json['holdingId']),
      qty: (json['qty'] as num?)?.toDouble(),
      unitPrice: (json['unitPrice'] as num?)?.toDouble(),
      priceCurrency: _nullableString(json['priceCurrency']),
      evidenceUrl: _nullableString(json['evidenceUrl']),
      costLabel: _nullableString(json['costLabel']),
      merchant: _nullableString(json['merchant']),
    );
  }

  final double amount;
  final String? category;
  final String date;
  final bool dateInferred;
  final String? destination;
  final String note;
  final TransactionSource source;
  final String? tag;
  final String time;
  final String? transactionNumber;
  final TransactionType type;
  final String? groupId;
  final String? direction;
  final String? accountId;
  final String? holdingId;
  final double? qty;
  final double? unitPrice;
  final String? priceCurrency;
  final String? evidenceUrl;
  final String? costLabel;
  final String? merchant;

  DateTime get utcDateTime => DateTime.parse('${date}T${time}Z').toUtc();

  String get utcMonth => '${date.substring(0, 4)}_${date.substring(5, 7)}';

  Map<String, dynamic> toJson() => {
    'date': date,
    'time': time,
    'type': type.name,
    'category': category,
    'tag': tag,
    'amount': amount,
    'note': note,
    'destination': destination,
    'transactionNumber': transactionNumber,
    'source': source.sheetValue,
    'dateInferred': dateInferred,
    if (groupId != null) 'groupId': groupId,
    if (direction != null) 'direction': direction,
    if (accountId != null) 'accountId': accountId,
    if (holdingId != null) 'holdingId': holdingId,
    if (qty != null) 'qty': qty,
    if (unitPrice != null) 'unitPrice': unitPrice,
    if (priceCurrency != null) 'priceCurrency': priceCurrency,
    if (evidenceUrl != null) 'evidenceUrl': evidenceUrl,
    if (costLabel != null) 'costLabel': costLabel,
    if (merchant != null) 'merchant': merchant,
  };
}

class TransactionRecord {
  const TransactionRecord({
    required this.id,
    required this.input,
    required this.createdAt,
    required this.updatedAt,
  });

  factory TransactionRecord.fromSheetRow(List<Object?> row) {
    if (row.length < 21) throw const FormatException('Incomplete sheet row.');
    final direction = row[4].toString();
    final category = row[10].toString();
    final qty = double.tryParse(row[7].toString()) ?? 0;
    final unitPrice = double.tryParse(row[8].toString()) ?? 0;
    return TransactionRecord(
      id: row[0].toString(),
      input: TransactionInput.fromJson({
        'date': row[2].toString(),
        'time': row[3].toString(),
        'type': category == 'Transfer'
            ? 'transfer'
            : direction == 'ADD'
            ? 'income'
            : 'expense',
        'category': category,
        'tag': row[11],
        'amount': qty * unitPrice,
        'note': row[12].toString(),
        'destination': row[14],
        'costLabel': row[13],
        'merchant': row[14],
        'transactionNumber': row[15],
        'evidenceUrl': row[16],
        'source': row[17].toString(),
        'dateInferred': _sheetBoolean(row[18]),
        'groupId': row[1],
        'direction': direction,
        'accountId': row[5],
        'holdingId': row[6],
        'qty': qty,
        'unitPrice': unitPrice,
        'priceCurrency': row[9],
      }),
      createdAt: DateTime.parse(row[19].toString()).toUtc(),
      updatedAt: DateTime.parse(row[20].toString()).toUtc(),
    );
  }

  final DateTime createdAt;
  final String id;
  final TransactionInput input;
  final DateTime updatedAt;

  List<Object?> toSheetRow() => [
    id,
    input.groupId ?? id,
    input.date,
    input.time,
    input.direction ??
        (input.type == TransactionType.income ? 'ADD' : 'REMOVE'),
    input.accountId ?? '',
    input.holdingId ?? '',
    input.qty ?? input.amount,
    input.unitPrice ?? 1,
    input.priceCurrency ?? 'THB',
    input.category ?? '',
    input.tag ?? '',
    input.note,
    input.costLabel ?? '',
    input.merchant ?? input.destination ?? '',
    input.transactionNumber ?? '',
    input.evidenceUrl ?? '',
    input.source.sheetValue,
    input.dateInferred,
    createdAt.toIso8601String(),
    updatedAt.toIso8601String(),
  ];

  Map<String, dynamic> toJson() => {
    'id': id,
    ...input.toJson(),
    'groupId': input.groupId ?? id,
    'direction':
        input.direction ??
        (input.type == TransactionType.income ? 'ADD' : 'REMOVE'),
    'accountId': input.accountId ?? '',
    'holdingId': input.holdingId ?? '',
    'qty': input.qty ?? input.amount,
    'unitPrice': input.unitPrice ?? 1,
    'priceCurrency': input.priceCurrency ?? 'THB',
    'evidenceUrl': input.evidenceUrl,
    'createdAt': createdAt.toIso8601String(),
    'updatedAt': updatedAt.toIso8601String(),
  };
}

String _dateOnly(DateTime date) {
  final year = date.year.toString().padLeft(4, '0');
  final month = date.month.toString().padLeft(2, '0');
  final day = date.day.toString().padLeft(2, '0');
  return '$year-$month-$day';
}

String _timeOnly(DateTime date) {
  final hour = date.hour.toString().padLeft(2, '0');
  final minute = date.minute.toString().padLeft(2, '0');
  final second = date.second.toString().padLeft(2, '0');
  return '$hour:$minute:$second';
}

String? _nullableString(Object? value) {
  final text = value?.toString().trim() ?? '';
  return text.isEmpty ? null : text;
}

bool _sheetBoolean(Object? value) {
  final normalized = value?.toString().trim().toLowerCase();
  return normalized == 'true';
}
