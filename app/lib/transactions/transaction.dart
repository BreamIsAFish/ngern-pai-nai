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
    if (row.length < 14) throw const FormatException('Incomplete sheet row.');
    return TransactionRecord(
      id: row[0].toString(),
      input: TransactionInput.fromJson({
        'date': row[1].toString(),
        'time': row[2].toString(),
        'type': row[3].toString(),
        'category': row[4].toString(),
        'tag': row[5],
        'amount': double.tryParse(row[6].toString()),
        'note': row[7].toString(),
        'destination': row[8],
        'transactionNumber': row[9],
        'source': row[10].toString(),
        'dateInferred': _sheetBoolean(row[11]),
        if (row.length > 14) 'groupId': row[14],
        if (row.length > 15) 'direction': row[15],
        if (row.length > 16) 'accountId': row[16],
        if (row.length > 17) 'holdingId': row[17],
        if (row.length > 18) 'qty': double.tryParse(row[18].toString()),
        if (row.length > 19) 'unitPrice': double.tryParse(row[19].toString()),
        if (row.length > 20) 'priceCurrency': row[20],
        if (row.length > 21) 'evidenceUrl': row[21],
      }),
      createdAt: DateTime.parse(row[12].toString()).toUtc(),
      updatedAt: DateTime.parse(row[13].toString()).toUtc(),
    );
  }

  final DateTime createdAt;
  final String id;
  final TransactionInput input;
  final DateTime updatedAt;

  List<Object?> toSheetRow() => [
    id,
    input.date,
    input.time,
    input.type.name,
    input.category ?? '',
    input.tag ?? '',
    input.amount,
    input.note,
    input.destination ?? '',
    input.transactionNumber ?? '',
    input.source.sheetValue,
    input.dateInferred,
    createdAt.toIso8601String(),
    updatedAt.toIso8601String(),
    input.groupId ?? id,
    input.direction ??
        (input.type == TransactionType.income ? 'ADD' : 'REMOVE'),
    input.accountId ?? 'kbank',
    input.holdingId ?? 'kbank-cash-thb',
    input.qty ?? input.amount,
    input.unitPrice ?? 1,
    input.priceCurrency ?? 'THB',
    input.evidenceUrl ?? '',
  ];

  Map<String, dynamic> toJson() => {
    'id': id,
    ...input.toJson(),
    'groupId': input.groupId ?? id,
    'direction':
        input.direction ??
        (input.type == TransactionType.income ? 'ADD' : 'REMOVE'),
    'accountId': input.accountId ?? 'kbank',
    'holdingId': input.holdingId ?? 'kbank-cash-thb',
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
