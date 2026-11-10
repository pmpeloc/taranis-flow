import {
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { DemoService } from './demo.service';

const MIN_INTERVAL_MS = 60_000;

// Reinicio público (sin auth) del botón "Restablecer demo".
@Controller('demo')
export class DemoController {
  // Límite de 1 por minuto con timestamp en memoria. Techo: vale para una sola instancia
  // de la API (la demo corre en una); con réplicas habría que moverlo a la base.
  private lastResetAt = 0;

  constructor(private readonly demo: DemoService) {}

  @Post('reset')
  @HttpCode(200)
  async reset() {
    const now = Date.now();
    if (now - this.lastResetAt < MIN_INTERVAL_MS) {
      throw new HttpException(
        'Se puede restablecer la demo una vez por minuto',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const previous = this.lastResetAt;
    this.lastResetAt = now;
    try {
      await this.demo.reset('button');
    } catch (e) {
      this.lastResetAt = previous; // un reinicio fallido no consume el cupo
      throw e;
    }
    return { ok: true };
  }
}
