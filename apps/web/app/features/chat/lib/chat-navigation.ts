export function chatUrl(chatId: string, _messageId?: string): string {
  return `/chat/${chatId}`;
}
