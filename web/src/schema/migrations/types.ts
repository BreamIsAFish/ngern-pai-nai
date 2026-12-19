export interface Workbook { sheets: Record<string, string[][]> }
export interface MigrationReport { messages: string[] }
export interface Migration { from: number; to: number; up(wb: Workbook): Workbook & { migrationReport?: MigrationReport }; down(wb: Workbook): Workbook }
