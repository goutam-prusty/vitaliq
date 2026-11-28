export interface DataSourceSeedDefinition {
  sourceType:
    | 'samsung_health'
    | 'health_connect'
    | 'doctor360_scale'
    | 'manual_entry'
    | 'food_database'
    | 'user_food'
    | 'lab_import'
    | 'system';
  displayName: string;
}

export const DEFAULT_WORKSPACE_DATA_SOURCES: DataSourceSeedDefinition[] = [
  { sourceType: 'samsung_health', displayName: 'Samsung Health' },
  { sourceType: 'health_connect', displayName: 'Health Connect' },
  { sourceType: 'doctor360_scale', displayName: 'Doctor 360 Scale' },
  { sourceType: 'manual_entry', displayName: 'Manual Entry' },
  { sourceType: 'food_database', displayName: 'Food Database' },
  { sourceType: 'user_food', displayName: 'User Food' },
  { sourceType: 'lab_import', displayName: 'Lab Report Import' },
  { sourceType: 'system', displayName: 'System' },
];
