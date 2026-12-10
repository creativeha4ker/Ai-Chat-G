import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface ProjectFileItem {
  path: string;
  language: string;
  content: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  authProvider: text('auth_provider').notNull().default('google'),
  role: text('role').notNull().default('user'),
  plan: text('plan').notNull().default('free'),
  subscriptionStatus: text('subscription_status').notNull().default('active'),
  dailyQuotaOverride: integer('daily_quota_override'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  language: text('language').notNull().default('en'),
  theme: text('theme').notNull().default('dark'),
  voiceOutputEnabled: boolean('voice_output_enabled').notNull().default(false),
  preferredVoice: text('preferred_voice').notNull().default('Kore'),
  defaultChatModel: text('default_chat_model').notNull().default('gemini-4-hydrogen'),
  githubUsername: text('github_username'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  language: text('language').notNull().default('en'),
  model: text('model').notNull().default('gemini-4-hydrogen'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  attachmentName: text('attachment_name'),
  attachmentMime: text('attachment_mime'),
  modelUsed: text('model_used'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const generatedImages = pgTable('generated_images', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  prompt: text('prompt').notNull(),
  mode: text('mode').notNull().default('generate'),
  aspectRatio: text('aspect_ratio').notNull().default('1:1'),
  resolution: text('resolution').notNull().default('1K'),
  modelUsed: text('model_used').notNull(),
  imageDataUrl: text('image_data_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  studioType: text('studio_type').notNull().default('code'),
  description: text('description').notNull().default(''),
  filesJson: jsonb('files_json').$type<ProjectFileItem[]>().notNull().default([]),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
  githubRepo: text('github_repo'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usageRecords = pgTable('usage_records', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  studio: text('studio').notNull(),
  action: text('action').notNull(),
  model: text('model').notNull(),
  tokensOrUnits: integer('tokens_or_units').notNull().default(1),
  status: text('status').notNull().default('success'),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const errorLogs = pgTable('error_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  studio: text('studio').notNull(),
  endpoint: text('endpoint').notNull(),
  statusCode: integer('status_code').notNull().default(500),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  settings: one(userSettings, {
    fields: [users.id],
    references: [userSettings.userId],
  }),
  conversations: many(conversations),
  generatedImages: many(generatedImages),
  projects: many(projects),
  usageRecords: many(usageRecords),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  user: one(users, {
    fields: [messages.userId],
    references: [users.id],
  }),
}));
