export interface Me {
  user: { userId: number; email: string; role: string; fullName: string | null };
  permissions: string[];
  customer: {
    CustomerID: number;
    FullName: string;
    PhoneNumber: string | null;
    Address: string | null;
  } | null;
  employee: {
    EmployeeID: number;
    FullName: string;
    PhoneNumber: string | null;
    JobTitle: string | null;
    IsActive: boolean;
    HiredAt: string | null;
  } | null;
}
