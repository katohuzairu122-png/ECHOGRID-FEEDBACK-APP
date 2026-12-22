/**
 * UGS-01A/B/C: activation progress DERIVED from authoritative backend state (programmes, rewards, branches, memberships). Nothing here is stored,
 * so there is no second source of truth and no way to fabricate completion: a step is done only when the backend says so.
 */
import { eligiblePrizeRewards, type ProgrammeDto } from '@/lib/loyalty-programmes';

export type ActivationStepId = 'programme' | 'earning' | 'rewards' | 'enrolment' | 'activation';
export type ActivationStepState = 'done' | 'current' | 'todo';

export interface ActivationStep {
  id: ActivationStepId;
  state: ActivationStepState;
  /** The existing, validated screen that completes this step (no duplicate form). */
  href: string;
}

export interface ActivationInput {
  programmes: readonly Pick<ProgrammeDto, 'type' | 'status' | 'config'>[];
  rewards: readonly { type: string; status: string }[];
  branchCount: number;
}

export interface ActivationState {
  steps: ActivationStep[];
  currentId: ActivationStepId | null;
  complete: boolean;
  /** No programme at all: the new-business case that opens the wizard. */
  fresh: boolean;
}

const HREF: Record<ActivationStepId, string> = {
  programme: '/dashboard/loyalty/programme?setup=1',
  earning: '/dashboard/loyalty/programme',
  rewards: '/dashboard/loyalty/rewards',
  enrolment: '/dashboard/branches',
  activation: '/dashboard/loyalty/programme',
};

export function deriveBusinessActivation(input: ActivationInput): ActivationState {
  const programme = input.programmes.find((p) => p.status !== 'retired' && p.status !== 'inactive');
  const active = programme?.status === 'active';
  const done: Record<ActivationStepId, boolean> = {
    programme: Boolean(programme),
    // The backend validates and persists the earning configuration with the programme; an empty config is not a configured programme.
    earning: Boolean(programme) && Object.keys(programme?.config ?? {}).length > 0,
    // Programme types that award a prize need at least one eligible reward; a type that does not still shows the step as satisfied by any active reward.
    rewards: programme
      ? eligiblePrizeRewards(input.rewards, programme.type).length > 0 || input.rewards.some((r) => r.status === 'active')
      : false,
    // The enrolment QR is issued per branch, so a branch is the authoritative prerequisite.
    enrolment: input.branchCount > 0,
    activation: active,
  };
  const order: ActivationStepId[] = ['programme', 'earning', 'rewards', 'enrolment', 'activation'];
  const currentId = order.find((id) => !done[id]) ?? null;
  return {
    steps: order.map((id) => ({ id, href: HREF[id], state: done[id] ? 'done' : id === currentId ? 'current' : 'todo' })),
    currentId,
    complete: currentId === null,
    fresh: !programme,
  };
}

export type CustomerStepId = 'find' | 'join' | 'card';

export interface CustomerActivationState {
  steps: { id: CustomerStepId; state: ActivationStepState; href: string }[];
  complete: boolean;
}

/** A member (at least one membership) has finished activation and is never forced to repeat it; browsing is never blocked. */
export function deriveCustomerActivation(membershipCount: number): CustomerActivationState {
  const member = membershipCount > 0;
  return {
    complete: member,
    steps: [
      { id: 'find', state: member ? 'done' : 'current', href: '/loyalty/join' },
      { id: 'join', state: member ? 'done' : 'todo', href: '/loyalty/join' },
      { id: 'card', state: member ? 'current' : 'todo', href: '/loyalty/dashboard/loyalties' },
    ],
  };
}
