import type { AiStatus, AppStatus } from '../bridge/types'
import Hamster from '../ui/Hamster'
import BottomNav from '../ui/BottomNav'
import useTheme from '../theme/useTheme'
import Icon from '../ui/Icon'
import { useState } from 'react'

interface Props { aiStatus?: AiStatus; busy: boolean; status: AppStatus; onDisconnect(): void; onHome(): void; onSummary(): void; onAdd(): void; onScanReceipt(): void; onImportMeowJot(): void; onManageSheet(): void; onManageAccounts(): void; onManageCategories(): void; onManageTags(): void; onManageAi(): void; onRollback(): void; onLoadSampleData(): void }
export default function SettingsPage({ aiStatus, busy, status, onDisconnect, onHome, onSummary, onAdd, onScanReceipt, onImportMeowJot, onManageSheet, onManageAccounts, onManageCategories, onManageTags, onManageAi, onRollback, onLoadSampleData }: Props) {
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const [sampleConfirm, setSampleConfirm] = useState(false)
  const { theme, toggleTheme } = useTheme()
  return <main className="profile-page">
    <header className="profile-hero"><div className="profile-art"><div className="journal-badge"><span>฿</span><small>Money journal</small></div><Hamster className="profile-hamster" pose="seed" size={150} /></div></header>
    <section className="profile-plan"><div><span>Money journal</span><strong>Plan with confidence</strong></div><button disabled title="Coming later" type="button">Learn more</button></section>
    <section className="profile-account"><div className="avatar">{status.accountEmail?.[0].toUpperCase() ?? 'G'}</div><div><strong>{status.accountEmail}</strong><span>{status.spreadsheetName} · Connected</span></div><button disabled={busy} onClick={onDisconnect} type="button">Disconnect</button></section>
    <h2>Settings</h2>
    <nav className="profile-menu">
      <button aria-label="Switch light or dark theme" aria-pressed={theme === 'dark'} onClick={toggleTheme} type="button"><span><Icon name="settings" /></span><div><strong>Appearance</strong><small>{theme === 'dark' ? 'Dark' : 'Light'} theme · Tap to switch</small></div><b><Icon name="chevron-right" /></b></button>
      <button onClick={onManageSheet} type="button"><span><Icon name="sheet" /></span><div><strong>Google Sheet</strong><small>Open your sheet and view its link</small></div><b><Icon name="chevron-right" /></b></button>
      <button onClick={onManageAccounts} type="button"><span><Icon name="card" /></span><div><strong>Accounts &amp; holdings</strong><small>Add, rename, reorder, or archive</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onImportMeowJot} type="button"><span><Icon name="upload" /></span><div><strong>Import from MeowJot</strong><small>Convert a CSV and add it to your Sheet</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onManageCategories} type="button"><span><Icon name="grid" /></span><div><strong>Manage categories</strong><small>Default and custom categories</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onManageTags} type="button"><span><Icon name="tag" /></span><div><strong>Manage tags</strong><small>Shared across all entry types</small></div><b><Icon name="chevron-right" /></b></button>
      <button onClick={onManageAi} type="button"><span><Icon name="key" /></span><div><strong>AI provider</strong><small>{aiStatus?.verified ? `${aiStatus.providerName} · ${aiStatus.model}` : aiStatus?.configured ? `${aiStatus.providerName} · ยังไม่ได้ตรวจสอบ` : 'ตั้งค่า API key เพื่อสแกนใบเสร็จ'}</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled title="Coming later" type="button"><span><Icon name="card" /></span><div><strong>Manage credit cards <em>New</em></strong><small>Coming later</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled title="Coming later" type="button"><span><Icon name="upload" /></span><div><strong>Export data</strong><small>Coming later</small></div><b><Icon name="chevron-right" /></b></button>
    </nav>
      {status.spreadsheetName && status.spreadsheetName !== 'NgernPaiNai_data' && <section className="sample-data-action"><strong>Test sheet</strong>{sampleConfirm ? <><p>Load sample accounts, holdings, prices, and November–December transactions into this sheet?</p><button disabled={busy} onClick={() => { setSampleConfirm(false); onLoadSampleData() }} type="button">Load sample data</button><button onClick={() => setSampleConfirm(false)} type="button">Cancel</button></> : <button disabled={busy || status.readOnly} onClick={() => setSampleConfirm(true)} type="button">Load sample data</button>}</section>}
    <details className="advanced-settings"><summary>Advanced</summary><p>Sheet schema v{status.sheetSchemaVersion ?? 'unknown'}</p>{status.sheetSchemaVersion === 4 && <button disabled={status.readOnly} onClick={() => setRollbackOpen(true)} type="button">Roll back to v3</button>}</details>
    {rollbackOpen && <section className="rollback-confirm" role="dialog" aria-modal="true" aria-labelledby="rollback-title"><h3 id="rollback-title">Roll back to v3?</h3><p>A backup copy will be created first. The app will remove the v4 account and holding columns.</p><button disabled={busy} onClick={() => { setRollbackOpen(false); onRollback() }} type="button">Create backup and roll back</button><button onClick={() => setRollbackOpen(false)} type="button">Cancel</button></section>}
    <BottomNav active="profile" readOnly={status.readOnly} onHome={onHome} onSummary={onSummary} onAdd={onAdd} onScanReceipt={onScanReceipt} onProfile={() => window.scrollTo(0, 0)} />
  </main>
}
