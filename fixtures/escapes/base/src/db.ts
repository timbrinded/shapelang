export interface Row {
  [column: string]: unknown;
}

export interface Database {
  selectFrom(table: string, where?: Row): Row[];
  insertInto(table: string, row: Row): void;
  update(table: string, where: Row, values: Row): void;
  deleteFrom(table: string, where?: Row): void;
}
