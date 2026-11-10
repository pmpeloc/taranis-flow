import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, ROLES_KEY } from './roles.decorator';
import { authClient, dataClient } from './supabase';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('Falta el token');

    // La validación del JWT va por el cliente anon; los datos, por el de servicio.
    const { data, error } = await authClient().auth.getUser(token);
    if (error || !data?.user) throw new UnauthorizedException('Token inválido');

    const { data: profile } = await dataClient()
      .from('profiles')
      .select('role, display_name')
      .eq('user_id', data.user.id)
      .maybeSingle();
    if (!profile) throw new ForbiddenException('Usuario sin perfil');

    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (required?.length && !required.includes(profile.role as Role)) {
      throw new ForbiddenException('Rol sin permiso');
    }

    req.user = {
      id: data.user.id,
      role: profile.role as Role,
      name: profile.display_name,
    };
    return true;
  }
}
