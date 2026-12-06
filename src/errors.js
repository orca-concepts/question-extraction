// A user-facing error: the CLI prints its message without a stack trace.
export class QxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QxError';
  }
}
