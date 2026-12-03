type DockerRun = (
  args: readonly string[],
  timeoutMs: number,
) => Promise<{ ok: boolean; stdout: string }>;

const COMMAND_TIMEOUT_MS = 6_000;

export function createDemoGatewayCheck(
  ids: readonly string[],
  run: DockerRun,
): () => Promise<void> {
  const gatewayIds = [...ids];
  let inFlight: Promise<void> | undefined;

  const exec = async (args: readonly string[]): Promise<string> => {
    const result = await run(args, COMMAND_TIMEOUT_MS);
    if (!result.ok) throw new Error('Gateway check failed.');
    return result.stdout;
  };

  const checkOne = async (id: string): Promise<void> => {
    const status = (await exec(['inspect', '--format', '{{.State.Status}}', id])).trim();
    if (status === 'running') return;
    if (status === 'exited') {
      await exec(['start', id]);
      return;
    }
    throw new Error('Gateway check failed.');
  };

  const checkAll = async (): Promise<void> => {
    for (const id of gatewayIds) await checkOne(id);
  };

  return (): Promise<void> => {
    if (inFlight === undefined) {
      inFlight = checkAll().finally(() => {
        inFlight = undefined;
      });
    }
    return inFlight;
  };
}
