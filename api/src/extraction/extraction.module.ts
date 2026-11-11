import { Module } from '@nestjs/common';
import { GovernanceModule } from '../governance/governance.module';
import { ExtractionController } from './extraction.controller';
import { ExtractionService } from './extraction.service';
import { AnthropicPdfReader, PDF_READER } from './pdf-reader';

@Module({
  imports: [GovernanceModule],
  controllers: [ExtractionController],
  providers: [ExtractionService, { provide: PDF_READER, useClass: AnthropicPdfReader }],
})
export class ExtractionModule {}
