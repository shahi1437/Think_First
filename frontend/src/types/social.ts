import { z } from "zod";

export const leaderboardEntryViewSchema = z.object({
  rank: z.number(),
  user_id: z.string(),
  display_name: z.string(),
  avatar_initials: z.string(),
  weekly_xp: z.number(),
  is_current_user: z.boolean(),
});
export type LeaderboardEntryView = z.infer<typeof leaderboardEntryViewSchema>;

export const weeklyLeaderboardViewSchema = z.object({
  iso_week: z.string(),
  show_on_leaderboard: z.boolean(),
  entries: z.array(leaderboardEntryViewSchema),
});
export type WeeklyLeaderboardView = z.infer<typeof weeklyLeaderboardViewSchema>;

export const groupMemberMilestoneViewSchema = z.object({
  user_id: z.string(),
  display_name: z.string(),
  avatar_initials: z.string(),
  role: z.enum(["owner", "member"]),
  current_streak: z.number(),
  badges_unlocked: z.number(),
  weekly_xp: z.number(),
});
export type GroupMemberMilestoneView = z.infer<
  typeof groupMemberMilestoneViewSchema
>;

export const studyGroupViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  course_id: z.string().nullable(),
  max_members: z.number(),
  member_count: z.number(),
  is_owner: z.boolean(),
  invite_code_plain: z.string().nullable().optional(),
  members: z.array(groupMemberMilestoneViewSchema),
  created_at: z.string(),
});
export type StudyGroupView = z.infer<typeof studyGroupViewSchema>;
