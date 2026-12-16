// @ts-check
/** Named error classes. Every async boundary throws one of these so the UI can show a human message. */

export class DecodeError extends Error {
  name = 'DecodeError';
  constructor(message = 'We couldn’t read this file. Try WAV, MP3, FLAC, OGG or M4A.') {
    super(message);
  }
}

export class FileTooLargeError extends Error {
  name = 'FileTooLargeError';
}

export class UnsupportedFileError extends Error {
  name = 'UnsupportedFileError';
  constructor(message = 'We couldn’t read this file. Try WAV, MP3, FLAC, OGG or M4A.') {
    super(message);
  }
}

export class StorageQuotaError extends Error {
  name = 'StorageQuotaError';
  constructor(message = 'Your browser storage is full. Delete old sessions to free space.') {
    super(message);
  }
}

export class StorageError extends Error {
  name = 'StorageError';
}

export class PromptValidationError extends Error {
  name = 'PromptValidationError';
}

export class SpeechError extends Error {
  name = 'SpeechError';
}

/** @param {unknown} err */
export function isQuotaError(err) {
  return (
    err instanceof StorageQuotaError ||
    (err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22))
  );
}

/**
 * Human message for any error shown in the UI.
 * @param {unknown} err
 */
export function humanMessage(err) {
  if (err instanceof DecodeError || err instanceof UnsupportedFileError || err instanceof FileTooLargeError) {
    return err.message;
  }
  if (isQuotaError(err)) return new StorageQuotaError().message;
  if (err instanceof PromptValidationError) return 'The smart prompt reply was not valid, so basic mode was used.';
  if (err instanceof SpeechError) return err.message;
  if (err instanceof Error) return `Something went wrong: ${err.message}`;
  return 'Something went wrong.';
}
