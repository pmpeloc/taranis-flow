export type FlagModule = 'credit_engine' | 'pdf_extraction';

export const FLAG_MODULES: FlagModule[] = ['credit_engine', 'pdf_extraction'];

export function isFlagModule(value: string): value is FlagModule {
  return (FLAG_MODULES as string[]).includes(value);
}
