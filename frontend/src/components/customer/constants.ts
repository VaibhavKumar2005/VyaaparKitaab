import { CATEGORY_TAXONOMY, TAXONOMY_CATEGORIES } from '../../lib/taxonomy';

export { CATEGORY_TAXONOMY };
export const CATEGORIES = TAXONOMY_CATEGORIES;

export type CustomerTab = 'overview' | 'forecast' | 'sync' | 'vault';

export const VALID_CUSTOMER_TABS: readonly CustomerTab[] = [
  'overview',
  'forecast',
  'sync',
  'vault',
] as const;

export function parseCustomerTab(raw: string | null): CustomerTab {
  if (raw && (VALID_CUSTOMER_TABS as readonly string[]).includes(raw)) {
    return raw as CustomerTab;
  }
  return 'overview';
}

export const MARKETPLACES = [
  'Amazon',
  'Flipkart',
  'Blinkit',
  'Myntra',
  'Zepto',
  'Instamart',
  'Direct UPI to Person / Contact',
  'Local Shop / Merchant',
  'Other',
];

export const PAYMENT_METHODS = [
  'UPI (Google Pay)',
  'UPI (PhonePe)',
  'UPI (Paytm)',
  'UPI',
  'Cash',
  'Credit Card',
  'Debit Card',
  'Bank Transfer (NEFT/IMPS)',
  'Cash on Delivery',
];
