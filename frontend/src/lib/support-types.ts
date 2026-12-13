export interface SupportTicket {
  SupportTicketID: number;
  TransactionID: number | null;
  CustomerName: string;
  AssignedToUserID: number | null;
  AssignedToEmail: string | null;
  Subject: string;
  Description: string;
  TicketStatus: string;
  CreatedAt: string;
  ResolvedAt: string | null;
  BookingID: number | null;
}

export interface SupportMessage {
  MessageID: number;
  SenderUserID: number;
  SenderEmail: string;
  SenderRole: string;
  MessageContent: string;
  SentAt: string;
}

export interface SupportDetail {
  ticket: SupportTicket;
  messages: SupportMessage[];
}
