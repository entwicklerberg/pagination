/** Ошибка неверных настроек или входных параметров пакета. */
export class PaginationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaginationConfigError';
  }
}
