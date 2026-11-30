import type { WorkspaceService } from "../src/services/contracts.js";

async function unused(): Promise<never> {
  throw new Error("Workspace team operation is not configured in this test.");
}

export const workspaceServiceDefaults: WorkspaceService = {
  async list() {
    return [];
  },
  async create() {
    return unused();
  },
  async rename() {
    return null;
  },
  async roleFor() {
    return null;
  },
  async verifyOwner() {
    return false;
  },
  async listMembers() {
    return [];
  },
  async listInvites() {
    return [];
  },
  async createInvite() {
    return unused();
  },
  async revokeInvite() {
    return false;
  },
  async updateMemberRole() {
    return unused();
  },
  async removeMember() {
    return false;
  },
  async acceptInvite() {
    return unused();
  },
};
