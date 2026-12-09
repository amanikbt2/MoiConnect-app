export interface TimestampedMessage {
  id?: unknown;
  _id?: unknown;
  clientMsgId?: unknown;
  createdAt?: unknown;
  isoDate?: unknown;
}

export const getMessageTimestampMs = (value: unknown): number | null => {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const messageTime = (message: TimestampedMessage): number | null =>
  getMessageTimestampMs(message.createdAt ?? message.isoDate);

const messageId = (message: TimestampedMessage): string =>
  String(message._id || message.id || message.clientMsgId || '');

export const compareMessagesChronologically = (
  left: TimestampedMessage,
  right: TimestampedMessage
): number => {
  const leftTime = messageTime(left);
  const rightTime = messageTime(right);

  if (leftTime !== null && rightTime !== null && leftTime !== rightTime) return leftTime - rightTime;
  if (leftTime === null && rightTime !== null) return -1;
  if (leftTime !== null && rightTime === null) return 1;

  const leftId = messageId(left);
  const rightId = messageId(right);
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
};

export const sortMessagesChronologically = <T extends TimestampedMessage>(messages: T[]): T[] =>
  messages
    .map((message, index) => ({ message, index }))
    .sort((left, right) =>
      compareMessagesChronologically(left.message, right.message) || left.index - right.index
    )
    .map(({ message }) => message);

const messageIdentityParts = (message: TimestampedMessage): string[] =>
  [message._id, message.id, message.clientMsgId]
    .filter((value): value is string | number => typeof value === 'string' || typeof value === 'number')
    .map(String)
    .filter(Boolean);

export const mergeMessagesByIdentity = <T extends TimestampedMessage>(
  existingMessages: T[],
  incomingMessages: T[]
): T[] => {
  const merged = [...existingMessages];

  for (const incoming of incomingMessages) {
    const incomingIds = new Set(messageIdentityParts(incoming));
    const existingIndex = incomingIds.size
      ? merged.findIndex((message) => messageIdentityParts(message).some((id) => incomingIds.has(id)))
      : -1;

    if (existingIndex === -1) {
      merged.push(incoming);
    } else {
      merged[existingIndex] = { ...merged[existingIndex], ...incoming };
    }
  }

  return sortMessagesChronologically(merged);
};

export const formatPreciseMessageTimestamp = (value: unknown): string => {
  const timestamp = getMessageTimestampMs(value);
  if (timestamp === null) return '';

  const date = new Date(timestamp);
  const datePart = date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit'
  });
  const timePart = date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const milliseconds = String(date.getMilliseconds()).padStart(3, '0');
  const offsetMinutes = -date.getTimezoneOffset();
  const offsetSign = offsetMinutes >= 0 ? '+' : '-';
  const offsetHours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0');
  const offsetRemainder = String(Math.abs(offsetMinutes) % 60).padStart(2, '0');
  return `${datePart} ${timePart}.${milliseconds} GMT${offsetSign}${offsetHours}:${offsetRemainder}`;
};
