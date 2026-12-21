import * as guards from '@tensorpass/aiconnect/guards';
import { decideApproval, approvalPolicyOf } from '@tensorpass/aiconnect/approval';
globalThis.AiConnectGuards = { ...guards, decideApproval, approvalPolicyOf };
