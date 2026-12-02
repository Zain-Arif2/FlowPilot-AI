import type {
  AiUsageToday,
  ApprovalDetailDto,
  ApprovalDto,
  ApprovalDecisionRequest,
  AgentExecutionStatusResponse,
  DocumentDto,
  DocumentUploadIntent,
  DocumentUploadRequest,
  ExecutionDto,
  ExecutionDetailDto,
  LoginRequest,
  RegisterRequest,
  ReportDto,
  User,
  Workspace,
  SaveWorkflowRequest,
  WorkflowDto,
  WorkflowProposal,
  WorkflowProposalRequest,
  StartExecutionRequest,
  RetryExecutionRequest,
  SupportAnalysisCreateRequest,
  SupportAnalysisDto,
  ReplyDraftDto,
  ReplyDraftEditRequest,
  ReplyDecisionRequest,
  WorkspaceInvite,
  WorkspaceInviteAcceptance,
  WorkspaceMember,
  WorkspaceMemberRole,
  CreateWorkspaceInviteRequest,
} from "@flowpilot/shared";

export interface WorkspaceAiUsageService {
  getToday(): Promise<AiUsageToday>;
}

export interface IssuedAuthTokens {
  readonly user: User;
  readonly accessToken: string;
  readonly refreshToken: string;
}

export interface AuthService {
  register(input: RegisterRequest): Promise<User>;
  login(input: LoginRequest): Promise<IssuedAuthTokens>;
  refresh(rawRefreshToken: string): Promise<IssuedAuthTokens | null>;
  verifyAccessToken(rawAccessToken: string): User | null;
  logout(rawRefreshToken: string | undefined): Promise<void>;
}

export interface WorkspaceService {
  list(userId: string): Promise<Workspace[]>;
  create(userId: string, name: string): Promise<Workspace>;
  rename(userId: string, workspaceId: string, name: string): Promise<Workspace | null>;
  roleFor(userId: string, workspaceId: string): Promise<WorkspaceMemberRole | null>;
  verifyOwner(userId: string, workspaceId: string): Promise<boolean>;
  listMembers(userId: string, workspaceId: string): Promise<WorkspaceMember[]>;
  listInvites(userId: string, workspaceId: string): Promise<WorkspaceInvite[]>;
  createInvite(
    userId: string,
    workspaceId: string,
    input: CreateWorkspaceInviteRequest,
  ): Promise<{
    readonly id: string;
    readonly token: string;
    readonly expiresAt: string;
  }>;
  revokeInvite(userId: string, workspaceId: string, inviteId: string): Promise<boolean>;
  updateMemberRole(
    userId: string,
    workspaceId: string,
    memberId: string,
    role: WorkspaceMemberRole,
  ): Promise<WorkspaceMember | null>;
  removeMember(userId: string, workspaceId: string, memberId: string): Promise<boolean>;
  acceptInvite(userId: string, token: string): Promise<WorkspaceInviteAcceptance>;
}

export interface DocumentService {
  list(userId: string, workspaceId: string): Promise<DocumentDto[]>;
  createUploadIntent(
    userId: string,
    workspaceId: string,
    input: DocumentUploadRequest,
  ): Promise<DocumentUploadIntent>;
  uploadDocument(
    userId: string,
    workspaceId: string,
    documentId: string,
    input: {
      readonly bytes: Uint8Array;
      readonly contentType: string;
    },
  ): Promise<DocumentDto>;
  completeUpload(
    userId: string,
    workspaceId: string,
    documentId: string,
  ): Promise<DocumentDto>;
  requestDeletion(
    userId: string,
    workspaceId: string,
    documentId: string,
  ): Promise<void>;
}

export interface WorkflowService {
  propose(
    userId: string,
    workspaceId: string,
    input: WorkflowProposalRequest,
  ): Promise<WorkflowProposal>;
  list(userId: string, workspaceId: string): Promise<WorkflowDto[]>;
  create(
    userId: string,
    workspaceId: string,
    input: SaveWorkflowRequest,
  ): Promise<WorkflowDto>;
  get(
    userId: string,
    workspaceId: string,
    workflowId: string,
  ): Promise<WorkflowDto | null>;
  update(
    userId: string,
    workspaceId: string,
    workflowId: string,
    expectedRevision: number,
    input: SaveWorkflowRequest,
  ): Promise<WorkflowDto>;
}

export interface ExecutionService {
  start(
    userId: string,
    workspaceId: string,
    workflowId: string,
    idempotencyKey: string,
    input: StartExecutionRequest,
  ): Promise<ExecutionDto>;
  list(userId: string, workspaceId: string): Promise<ExecutionDto[]>;
  get(
    userId: string,
    workspaceId: string,
    executionId: string,
  ): Promise<ExecutionDetailDto | null>;
  retry(
    userId: string,
    workspaceId: string,
    executionId: string,
    input: RetryExecutionRequest,
  ): Promise<ExecutionDto>;
}

export interface ReportService {
  list(userId: string, workspaceId: string): Promise<ReportDto[]>;
  get(userId: string, workspaceId: string, reportId: string): Promise<ReportDto | null>;
}

export interface ApprovalService {
  list(userId: string, workspaceId: string, status?: string): Promise<ApprovalDto[]>;
  get(
    userId: string,
    workspaceId: string,
    approvalId: string,
  ): Promise<ApprovalDetailDto | null>;
  decide(
    userId: string,
    workspaceId: string,
    approvalId: string,
    input: ApprovalDecisionRequest,
  ): Promise<ApprovalDto>;
}

export interface AgentExecutionService {
  create(
    userId: string,
    workspaceId: string,
    goal: string,
  ): Promise<AgentExecutionStatusResponse>;
  get(
    userId: string,
    workspaceId: string,
    executionId: string,
  ): Promise<AgentExecutionStatusResponse | null>;
}

export interface SupportAnalysisService {
  create(
    userId: string,
    workspaceId: string,
    input: SupportAnalysisCreateRequest,
  ): Promise<SupportAnalysisDto>;
  list(userId: string, workspaceId: string): Promise<SupportAnalysisDto[]>;
  get(
    userId: string,
    workspaceId: string,
    analysisId: string,
  ): Promise<SupportAnalysisDto | null>;
  retry(
    userId: string,
    workspaceId: string,
    analysisId: string,
  ): Promise<SupportAnalysisDto>;
  updateReply(
    userId: string,
    workspaceId: string,
    replyId: string,
    input: ReplyDraftEditRequest,
  ): Promise<ReplyDraftDto>;
  decideReply(
    userId: string,
    workspaceId: string,
    replyId: string,
    input: ReplyDecisionRequest,
  ): Promise<ReplyDraftDto>;
}
