import { handleGarminRequest, type GarminWorkerEnv } from '../../src/domain/garminWorker';

export default {
  fetch(request: Request, env: GarminWorkerEnv): Promise<Response> {
    return handleGarminRequest(request, env);
  },
};
