export interface MessageResponse {
  message: string;
}

export function toMessageResponse(message: string): MessageResponse {
  return { message };
}
