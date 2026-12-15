import { accountsV1 } from './accounts-v1'
import { sheetsV5 } from './sheets-v5'
import { sheetsV6 } from './sheets-v6'
export const migrations = [accountsV1, sheetsV5, sheetsV6]
