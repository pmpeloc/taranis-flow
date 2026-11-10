import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard';
import { authClient, dataClient } from './supabase';

jest.mock('./supabase');

function ctx(headers: Record<string, string>, roles?: string[]) {
  const req: any = { headers };
  const context = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(roles),
  } as unknown as Reflector;
  return { req, context, guard: new AuthGuard(reflector) };
}

function mockUser(role: string) {
  (authClient as jest.Mock).mockReturnValue({
    auth: {
      getUser: jest
        .fn()
        .mockResolvedValue({ data: { user: { id: 'u1' } }, error: null }),
    },
  });
  (dataClient as jest.Mock).mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: { role, display_name: 'Ana' },
              error: null,
            }),
        }),
      }),
    }),
  });
}

describe('AuthGuard', () => {
  it('sin token responde 401', async () => {
    const { context, guard } = ctx({}, ['manager']);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('token inválido responde 401', async () => {
    (authClient as jest.Mock).mockReturnValue({
      auth: {
        getUser: jest
          .fn()
          .mockResolvedValue({ data: { user: null }, error: new Error('x') }),
      },
    });
    const { context, guard } = ctx({ authorization: 'Bearer malo' }, [
      'manager',
    ]);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('seller en ruta de manager responde 403', async () => {
    mockUser('seller');
    const { context, guard } = ctx({ authorization: 'Bearer ok' }, ['manager']);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('manager pasa y deja req.user', async () => {
    mockUser('manager');
    const { req, context, guard } = ctx({ authorization: 'Bearer ok' }, [
      'manager',
    ]);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toEqual({ id: 'u1', role: 'manager', name: 'Ana' });
  });

  it('sin @Roles basta con estar autenticado', async () => {
    mockUser('seller');
    const { context, guard } = ctx({ authorization: 'Bearer ok' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });
});
