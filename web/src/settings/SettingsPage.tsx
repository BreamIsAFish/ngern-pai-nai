import type { AiStatus, AppStatus } from '../bridge/types'
import BottomNav from '../ui/BottomNav'
import useTheme from '../theme/useTheme'
import Icon from '../ui/Icon'
import { useState } from 'react'
import useSkin from '../theme/useSkin'
import { skins } from '../theme/skins'

interface Props { aiStatus?: AiStatus; busy: boolean; status: AppStatus; onDisconnect(): void; onHome(): void; onSummary(): void; onAdd(): void; onScanReceipt(): void; onImportMeowJot(): void; onManageSheet(): void; onManageAccounts(): void; onManageCategories(): void; onManageTags(): void; onManageAi(): void; onRollback(): void; onLoadSampleData(): void; onClearTestData(): void }
export default function SettingsPage({ aiStatus, busy, status, onDisconnect, onHome, onSummary, onAdd, onScanReceipt, onImportMeowJot, onManageSheet, onManageAccounts, onManageCategories, onManageTags, onManageAi, onRollback, onLoadSampleData, onClearTestData }: Props) {
  const [rollbackOpen, setRollbackOpen] = useState(false)
  const [sampleConfirm, setSampleConfirm] = useState(false)
  const [clearConfirm, setClearConfirm] = useState(false)
  const [skinPickerOpen, setSkinPickerOpen] = useState(false)
  const { theme, toggleTheme } = useTheme()
  const { skin, setSkin } = useSkin()
  return <main className="profile-page minimal-page">
    <header className="home-topbar"><h1 className="page-title">Settings</h1></header>
    <section className="profile-account form-card"><div className="avatar">{status.accountEmail?.[0].toUpperCase() ?? 'G'}</div><div><strong>{status.accountEmail}</strong><span>{status.spreadsheetName} · Connected</span></div><button className="text-action" disabled={busy} onClick={onDisconnect} type="button">Disconnect</button></section>
    <nav className="profile-menu form-card">
      <button aria-label="Switch light or dark theme" aria-pressed={theme === 'dark'} onClick={toggleTheme} type="button"><span><Icon name="settings" /></span><div><strong>Appearance</strong><small>{theme === 'dark' ? 'Dark' : 'Light'} theme · Tap to switch</small></div><b><Icon name="chevron-right" /></b></button>
      <button aria-expanded={skinPickerOpen} onClick={() => setSkinPickerOpen(open => !open)} type="button"><span><Icon name="settings" /></span><div><strong>Theme</strong><small>{skin.name} · Choose a skin</small></div><b><Icon name="chevron-right" /></b></button>
      {skinPickerOpen && <div aria-label="Choose a theme" className="skin-picker" role="group">{skins.map(option => {
        const Preview = option.preview
        return <button aria-pressed={skin.id === option.id} className="skin-choice" key={option.id} onClick={() => { void setSkin(option.id); setSkinPickerOpen(false) }} type="button"><Preview /><span>{option.name}</span>{skin.id === option.id && <b aria-label="Current theme">✓</b>}</button>
      })}</div>}
      {skin.SettingsRows && <skin.SettingsRows />}
      <button onClick={onManageSheet} type="button"><span><Icon name="sheet" /></span><div><strong>Google Sheet</strong><small>Open your sheet and view its link</small></div><b><Icon name="chevron-right" /></b></button>
      <button onClick={onManageAccounts} type="button"><span><Icon name="card" /></span><div><strong>Accounts &amp; holdings</strong><small>Add, rename, reorder, or archive</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onImportMeowJot} type="button"><span><Icon name="upload" /></span><div><strong>Import from MeowJot</strong><small>Convert a CSV and add it to your Sheet</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onManageCategories} type="button"><span><Icon name="grid" /></span><div><strong>Manage categories</strong><small>Default and custom categories</small></div><b><Icon name="chevron-right" /></b></button>
      <button disabled={status.readOnly} onClick={onManageTags} type="button"><span><Icon name="tag" /></span><div><strong>Manage tags</strong><small>Shared across all entry types</small></div><b><Icon name="chevron-right" /></b></button>
      <button onClick={onManageAi} type="button"><span><Icon name="key" /></span><div><strong>AI provider</strong><small>{aiStatus?.verified ? `${aiStatus.providerName} · ${aiStatus.model}` : aiStatus?.configured ? `${aiStatus.providerName} · ยังไม่ได้ตรวจสอบ` : 'ตั้งค่า API key เพื่อสแกนใบเสร็จ'}</small></div><b><Icon name="chevron-right" /></b></button>
    </nav>
      {status.spreadsheetName && status.spreadsheetName !== 'NgernPaiNai_data' && <section className="sample-data-action form-card"><strong>Test sheet</strong>{sampleConfirm ? <><p>Load sample accounts, holdings, prices, and November–December transactions into this sheet?</p><button disabled={busy} onClick={() => { setSampleConfirm(false); onLoadSampleData() }} type="button">Load sample data</button><button onClick={() => setSampleConfirm(false)} type="button">Cancel</button></> : <button disabled={busy || status.readOnly} onClick={() => setSampleConfirm(true)} type="button">Load sample data</button>}{clearConfirm ? <><p>Delete all accounts, holdings, transactions and prices in the TEST sheet? Categories and tags stay.</p><button disabled={busy || status.readOnly} onClick={() => { setClearConfirm(false); onClearTestData() }} type="button">Confirm clear</button><button onClick={() => setClearConfirm(false)} type="button">Cancel</button></> : <button disabled={busy || status.readOnly} onClick={() => setClearConfirm(true)} type="button">Clear test data</button>}</section>}
    <details className="advanced-settings"><summary>Advanced</summary><p>Sheet format v{status.sheetSchemaVersion ?? 'unknown'}</p>{(status.sheetSchemaVersion ?? 0) >= 2 && <button disabled={status.readOnly} onClick={() => setRollbackOpen(true)} type="button">Roll back to v1</button>}</details>
    {rollbackOpen && <section className="rollback-confirm" role="dialog" aria-modal="true" aria-labelledby="rollback-title"><h3 id="rollback-title">Roll back to v1?</h3><p>A backup copy will be created first. The app will restore the previous sheet format.</p><button disabled={busy} onClick={() => { setRollbackOpen(false); onRollback() }} type="button">Create backup and roll back</button><button onClick={() => setRollbackOpen(false)} type="button">Cancel</button></section>}
    <BottomNav active="profile" readOnly={status.readOnly} onHome={onHome} onSummary={onSummary} onAdd={onAdd} onScanReceipt={onScanReceipt} onProfile={() => window.scrollTo(0, 0)} />
  </main>
}
