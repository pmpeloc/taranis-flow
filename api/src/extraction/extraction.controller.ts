import {
  BadRequestException,
  Controller,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../common/auth.guard';
import { Roles } from '../common/roles.decorator';
import { ExtractionService, NOT_PROPOSAL_MESSAGE } from './extraction.service';

@UseGuards(AuthGuard)
@Controller()
export class ExtractionController {
  constructor(private readonly extraction: ExtractionService) {}

  // El tope real (2 MB) lo aplica el servicio con un mensaje claro; multer solo corta lo enorme.
  @Post('extraction')
  @Roles('seller')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async extract(@UploadedFile() file: Express.Multer.File | undefined, @Req() req: { ip?: string }) {
    if (!file) throw new BadRequestException('Falta el archivo PDF');
    const result = await this.extraction.extract(file.buffer, req.ip ?? 'unknown');
    return result.looksLikeProposal ? result : { ...result, message: NOT_PROPOSAL_MESSAGE };
  }
}
