import { api, type Schemas, unwrap } from "@/shared/api/client";

export type Org = Schemas["OrgOut"];
export type StaffMember = Schemas["StaffOut"];
export type Invite = Schemas["InviteOut"];
export type InviteIn = Schemas["InviteIn"];
export type Consultant = Schemas["Consultant"];

export const getOrg = () => unwrap(api.GET("/api/v1/org"));
export const listStaff = () => unwrap(api.GET("/api/v1/org/staff"));
export const listInvites = () => unwrap(api.GET("/api/v1/org/invites"));
export const listConsultants = () => unwrap(api.GET("/api/v1/org/consultants"));
export const sendInvite = (body: InviteIn) =>
  unwrap(api.POST("/api/v1/org/invites", { body }));
export const revokeInvite = (inviteId: string) =>
  unwrap(
    api.DELETE("/api/v1/org/invites/{invite_id}", {
      params: { path: { invite_id: inviteId } },
    }),
  );
export const verifyRegistration = (userId: string) =>
  unwrap(
    api.POST("/api/v1/org/staff/{user_id}/verify", {
      params: { path: { user_id: userId } },
    }),
  );
export const setActive = (userId: string, active: boolean) =>
  unwrap(
    api.PATCH("/api/v1/org/staff/{user_id}", {
      params: { path: { user_id: userId } },
      body: { active },
    }),
  );

export type Profile = Schemas["Profile"];
export type Person = Schemas["Person"];
export type Team = Schemas["Team"];
export type Branch = Schemas["BranchOut"];

export const getProfile = () => unwrap(api.GET("/api/v1/org/me"));
export const getDirectory = (branchId?: string) =>
  unwrap(
    api.GET("/api/v1/org/directory", {
      params: { query: branchId ? { branch_id: branchId } : {} },
    }),
  );
export const changePassword = (
  current_password: string,
  new_password: string,
) =>
  unwrap(
    api.POST("/api/v1/auth/password", {
      body: { current_password, new_password },
    }),
  );
