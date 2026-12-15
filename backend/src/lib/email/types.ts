export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}
