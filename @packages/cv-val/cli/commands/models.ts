import { ModelResolver } from '../adapters/model-resolver';
import { CliLogger, CliProgressReporter } from '../adapters/logging';
import { success } from '../schema/output';
import { CliOptions } from '../schema/types';

export async function modelsCommand(options: CliOptions, startedAt: number) {
  const progress = new CliProgressReporter(new CliLogger(options.quiet, options.verbose));
  progress.step('resolving model root');
  const resolver = new ModelResolver(options);
  const models = await resolver.list();
  progress.done('resolved models');

  return success('models', Date.now() - startedAt, {
    summary: {
      modelRoot: resolver.root(),
      count: models.length,
      available: models.filter((model) => model.available).length,
      models,
    },
  });
}
