const { z } = require('zod');
const { optionalUuid, optionalStr, optionalEmail, optionalDate, optionalNum, boolFromForm } = require('./common');

const leadCreateSchema = z.object({
  full_name: z.string().trim().min(2, 'Customer name is required').max(150),
  phone: z.string().trim().min(7, 'Valid mobile number is required').max(30),
  alternate_phone: optionalStr(30),
  email: optionalEmail,
  address: optionalStr(500),
  city: optionalStr(80),
  state: optionalStr(80),
  source_id: optionalUuid,
  product_id: optionalUuid,
  interested_in: optionalStr(150),
  status_id: optionalUuid,
  assigned_to: optionalUuid,
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  estimated_value: optionalNum(0),
  next_follow_up_at: optionalDate,
  notes: optionalStr(2000),
  whatsapp_opt_in: boolFromForm(true),
});

const leadUpdateSchema = leadCreateSchema.partial();

const customerSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(150),
  phone: z.string().trim().min(7, 'Phone number is required').max(30),
  alternate_phone: optionalStr(30),
  email: optionalEmail,
  address: optionalStr(500),
  city: optionalStr(80),
  state: optionalStr(80),
  assigned_to: optionalUuid,
  status: z.enum(['active', 'inactive', 'churned']).default('active'),
  customer_since: optionalDate,
  whatsapp_opt_in: boolFromForm(true),
  notes: optionalStr(2000),
});

const employeeCreateSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().toLowerCase().email('Valid email is required').max(150),
  password: z.string().min(8, 'Password must be at least 8 characters').max(100),
  phone: optionalStr(30),
  address: optionalStr(500),
  department: optionalStr(80),
  designation: optionalStr(80),
  role_id: z.string().uuid('Role is required'),
  manager_id: optionalUuid,
  joining_date: optionalDate,
  advisor_code: optionalStr(40),
  advisor_status: z.enum(['active', 'inactive', 'onboarding']).optional(),
  recruited_by: optionalUuid,
  monthly_sales_target: optionalNum(0),
  monthly_premium_target: optionalNum(0),
  monthly_calls_target: optionalNum(0),
  status: z.enum(['active', 'inactive', 'suspended']).default('active'),
});

const employeeUpdateSchema = employeeCreateSchema.omit({ password: true }).partial();

const teamSchema = z.object({
  name: z.string().trim().min(2, 'Team name is required').max(120),
  description: optionalStr(500),
  manager_id: optionalUuid,
  is_active: boolFromForm(true),
});

const callLogSchema = z.object({
  lead_id: optionalUuid,
  customer_id: optionalUuid,
  phone_number: z.string().trim().min(5, 'Phone number is required').max(30),
  call_type: z.enum(['incoming', 'outgoing', 'missed']),
  call_status: z.enum(['connected', 'not_answered', 'busy', 'failed', 'completed']),
  called_at: optionalDate,
  duration_seconds: optionalNum(0),
  notes: optionalStr(2000),
  next_follow_up_at: optionalDate,
});

const followUpSchema = z.object({
  lead_id: optionalUuid,
  customer_id: optionalUuid,
  assigned_to: optionalUuid,
  title: z.string().trim().min(2, 'Title is required').max(150),
  notes: optionalStr(2000),
  scheduled_at: z.string().min(1, 'Scheduled date/time is required'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  status: z.enum(['pending', 'completed', 'overdue', 'cancelled']).optional(),
});

const saleSchema = z.object({
  customer_id: z.string().uuid('Customer is required'),
  lead_id: optionalUuid,
  assigned_to: optionalUuid,
  product_id: optionalUuid,
  product_name: optionalStr(150),
  deal_value: z.preprocess((v) => Number(v), z.number().finite().positive('Deal value must be greater than zero')),
  discount: optionalNum(0),
  payment_status: z.enum(['pending', 'partial', 'paid', 'failed', 'refunded']).default('pending'),
  payment_date: optionalDate,
  transaction_ref: optionalStr(150),
  notes: optionalStr(2000),
});

const productSchema = z.object({
  code: optionalStr(40),
  name: z.string().trim().min(2, 'Product name is required').max(150),
  category: optionalStr(80),
  description: optionalStr(1000),
  price: optionalNum(0),
  tax_rate: optionalNum(0),
  default_commission_rate: optionalNum(0),
  is_active: boolFromForm(true),
});

const noteSchema = z.object({
  entity_type: z.enum(['lead', 'customer', 'sale', 'employee']),
  entity_id: z.string().uuid(),
  content: z.string().trim().min(1, 'Note cannot be empty').max(3000),
  is_pinned: boolFromForm(false),
});

module.exports = {
  leadCreateSchema,
  leadUpdateSchema,
  customerSchema,
  employeeCreateSchema,
  employeeUpdateSchema,
  teamSchema,
  callLogSchema,
  followUpSchema,
  saleSchema,
  productSchema,
  noteSchema,
};
