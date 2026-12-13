export interface Category {
  CategoryID: number;
  CategoryName: string;
  Description: string | null;
  IsActive: boolean;
}

export interface Service {
  ServiceID: number;
  CategoryID: number;
  CategoryName: string;
  CategoryActive: boolean;
  ServiceName: string;
  Description: string | null;
  BasePrice: string;
  PricingType: "FIXED" | "STARTING_AT";
  IsActive: boolean;
}
