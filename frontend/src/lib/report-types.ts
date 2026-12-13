export interface RevenueMonth {
  month: string;
  payments: string;
  refunds: string;
  net: string;
}

export interface Dashboard {
  range: { from: string; to: string };
  bookingsByStatus: { BookingStatus: string; total: number }[];
  revenueByMonth: RevenueMonth[];
  revenueTotal: string;
  topServices: { ServiceName: string; jobs: number; agreedTotal: string }[];
  rating: { average: string | null; count: number };
  jobsInPool: number;
  unpaid: {
    total: string;
    invoices: {
      InvoiceID: number;
      InvoiceNumber: string;
      CustomerName: string;
      InvoiceStatus: string;
      BalanceDue: string;
      TransactionStatus: string;
    }[];
  };
  upcomingShoots: {
    TransactionID: number;
    EventDate: string;
    PreferredStartTime: string;
    EventLocation: string;
    ServiceName: string;
    TransactionStatus: string;
    EmployeeName: string | null;
  }[];
  workload: { EmployeeID: number; FullName: string; heldJobs: number; completedLast30Days: number }[];
}
