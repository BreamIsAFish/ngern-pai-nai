import createMockBridge from './createMockBridge'
import createNativeBridge from './createNativeBridge'
import type { BridgeClient, BridgeOperation, BridgeOperations } from './types'

const transport = window.FlutterBridge ? createNativeBridge() : createMockBridge()
const writes = new Set<BridgeOperation>([
  'sheet.bootstrap', 'sheet.restore', 'sheet.createReplacement', 'sheet.resetTransactions', 'testData.clear',
  'schema.acquireLock', 'schema.releaseLock', 'schema.setVersion', 'sheet.backupCopy', 'sheet.writeWorkbook',
  'transactions.create', 'transactions.update', 'transactions.delete', 'transactions.createGroup', 'transactions.updateGroup', 'transactions.deleteGroup',
  'accounts.create', 'accounts.update', 'accounts.reorder', 'accounts.delete', 'holdings.create', 'holdings.update', 'holdings.delete', 'prices.append',
  'categories.create', 'categories.update', 'categories.delete', 'tags.create', 'tags.update', 'tags.delete',
  'imports.meowjot', 'receipts.acceptPrivacy', 'receipts.process', 'receipts.cancel', 'receipts.discard',
])
let writableSheetAllowed = false

export function setV2SheetWriteAllowed(allowed: boolean) {
  writableSheetAllowed = allowed
}

const bridge: BridgeClient = {
  request<Operation extends BridgeOperation>(operation: Operation, payload: BridgeOperations[Operation]['payload']) {
    if (writes.has(operation) && !writableSheetAllowed) {
      return Promise.reject(new Error('v2 is in testing and won’t change this sheet.'))
    }
    return transport.request(operation, payload)
  },
}

export default bridge

