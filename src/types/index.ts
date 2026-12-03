/**
 * Application data model. Zod schemas double as the validator for anything
 * read back from localStorage, so a corrupted or outdated workspace is detected
 * instead of crashing the UI.
 */
import { z } from "zod";
import {
  ASSIGNMENT_TEAMS,
  CLASSIFICATION_SOURCES,
  ClassificationSchema,
  ISSUE_LOCATIONS,
  RequestContextSchema,
} from "../lib/classification/schema.js";

export * from "../lib/classification/schema.js";

export const WORK_STATUSES = ["Awaiting Review", "Approved", "Assigned", "In Progress", "Resolved"] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];

export const ActivityEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.enum(["System", "Reviewer", "Resident"]),
  action: z.string(),
  from: z.string().optional(),
  to: z.string().optional(),
  note: z.string().optional(),
});
export type ActivityEntry = z.infer<typeof ActivityEntrySchema>;

export const WorkOrderSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  assignedTeam: z.enum(ASSIGNMENT_TEAMS).nullable(),
});
export type WorkOrder = z.infer<typeof WorkOrderSchema>;

export const MaintenanceRequestSchema = z.object({
  id: z.string(),
  propertyId: z.string(),
  unit: z.string(),
  title: z.string(),
  description: z.string(),
  location: z.enum(ISSUE_LOCATIONS).optional(),
  duration: z.string().optional(),
  context: RequestContextSchema,
  submittedAt: z.string(),

  /** Current classification (after any reviewer edits). */
  classification: ClassificationSchema,
  /** What the classifier originally suggested, kept for the audit trail. */
  originalClassification: ClassificationSchema,
  classificationSource: z.enum(CLASSIFICATION_SOURCES),
  classificationModel: z.string().optional(),
  safetyOverrides: z.array(z.string()),
  disagreement: z.string().nullable(),
  /** Emergency warning shown at intake. Never cleared, even after a downgrade. */
  safetyWarning: z.string().nullable(),

  reviewStatus: z.enum(["Pending", "Approved"]),
  reviewedAt: z.string().optional(),
  editedByReviewer: z.boolean(),

  status: z.enum(WORK_STATUSES),
  needsClarification: z.boolean(),
  duplicateReview: z.boolean(),
  duplicateOf: z.string().optional(),

  workOrder: WorkOrderSchema.nullable(),
  resolvedAt: z.string().optional(),
  resolution: z.string().optional(),
  activity: z.array(ActivityEntrySchema),
});
export type MaintenanceRequest = z.infer<typeof MaintenanceRequestSchema>;

export const WorkspaceSchema = z.object({
  version: z.literal(1),
  requests: z.array(MaintenanceRequestSchema),
  counters: z.object({ request: z.number().int(), workOrder: z.number().int() }),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export interface Property {
  id: string;
  name: string;
  borough: string;
  units: number;
}
