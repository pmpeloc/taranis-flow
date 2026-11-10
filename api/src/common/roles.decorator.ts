import { SetMetadata } from '@nestjs/common';

export type Role = 'seller' | 'analyst' | 'manager' | 'warehouse' | 'director';

export const ROLES_KEY = 'roles';

// Restringe una ruta a los roles indicados (requiere AuthGuard).
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export interface AuthUser {
  id: string;
  role: Role;
  name: string;
}
