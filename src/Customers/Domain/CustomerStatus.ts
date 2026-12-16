export const CustomerStatus = {
  Pending: 'PENDING',
  Active: 'ACTIVE',
  Suspended: 'SUSPENDED',
  Inactive: 'INACTIVE',
} as const;
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus];

export type StatusAction = 'activate' | 'suspend' | 'inactivate' | 'reactivate';

/** Máquina de estados: de onde cada ação pode partir e para onde leva. */
export const TRANSITIONS: Record<StatusAction, { from: CustomerStatus[]; to: CustomerStatus; needsReason: boolean }> = {
  activate: { from: [CustomerStatus.Pending, CustomerStatus.Suspended], to: CustomerStatus.Active, needsReason: false },
  suspend: { from: [CustomerStatus.Active], to: CustomerStatus.Suspended, needsReason: true },
  inactivate: {
    from: [CustomerStatus.Pending, CustomerStatus.Active, CustomerStatus.Suspended],
    to: CustomerStatus.Inactive,
    needsReason: true,
  },
  reactivate: { from: [CustomerStatus.Inactive], to: CustomerStatus.Active, needsReason: false },
};

export const STATUS_LABEL: Record<CustomerStatus, string> = {
  [CustomerStatus.Pending]: 'Pendente',
  [CustomerStatus.Active]: 'Ativo',
  [CustomerStatus.Suspended]: 'Suspenso',
  [CustomerStatus.Inactive]: 'Inativo',
};
