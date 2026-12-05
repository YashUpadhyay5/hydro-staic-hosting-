import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(backendRoot, '..');

// Load backend .env first if present, falling back to repo root .env
dotenv.config({ path: path.join(backendRoot, '.env') });
dotenv.config({ path: path.join(repoRoot, '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('WorkFlowOS'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),

  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5434),
  DB_NAME: z.string().min(1).default('work_management'),
  DB_USER: z.string().min(1).default('wm_app_user'),
  DB_PASSWORD: z.string().min(1).default('local_wm_app_change_me'),
  DB_SSL: z.string().default('false').transform((v) => v === 'true'),

  REDIS_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  REDIS_HOST: z.string().min(1).default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6380),
  REDIS_PASSWORD: z.string().optional().default(''),

  HYDRO_JWT_SECRET: z.string().default('super_secret_hrms_token_key_2026'),
  HYDRO_DATABASE_URL: z.string().default('postgres://hydro_admin:hydro_secure_pass_2026@127.0.0.1:5432/hydro_hrms'),

  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('D:/hydro-copy/Hydro/workflow-backend/storage/files'),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev_only_replace_access_secret_min_32_chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_only_replace_refresh_secret_min_32_chars'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECRET: z.string().min(16).default('dev_only_replace_cookie_secret_min_32_chars'),
  CSRF_SECRET: z.string().min(16).default('dev_only_replace_csrf_secret_min_32_chars'),

  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),

  S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
  S3_PUBLIC_ENDPOINT: z.string().url().default('http://localhost:9000'),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(1).default('work-management-files'),
  S3_ACCESS_KEY: z.string().min(1).default('minioadmin'),
  S3_SECRET_KEY: z.string().min(1).default('minioadmin123'),
  S3_FORCE_PATH_STYLE: z.string().default('true').transform((v) => v === 'true'),
  MAX_FILE_SIZE_BYTES: z.coerce.number().int().positive().default(52428800),

  MALWARE_SCANNER: z.enum(['clamav', 'noop']).default('clamav'),
  CLAMAV_HOST: z.string().default('localhost'),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z.string().default('false').transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().email().default('noreply@workplatform.local'),

  COMPARISON_QUEUE_NAME: z.string().default('file-comparisons'),
  COMPARISON_RESULT_QUEUE_NAME: z.string().default('file-comparison-results'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const data = parsed.data;
const resolvedDbName = data.NODE_ENV === 'test'
  ? (process.env.DB_TEST_NAME || 'work_management_test')
  : data.DB_NAME;

export const env = {
  ...data,
  DB_NAME: resolvedDbName,
  corsAllowedOrigins: data.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  isProduction: data.NODE_ENV === 'production',
  isTest: data.NODE_ENV === 'test',
};

export default env;
