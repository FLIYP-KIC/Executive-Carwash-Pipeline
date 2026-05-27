import { task } from "@trigger.dev/sdk/v3";

export const helloTask = task({
  id: "hello",
  run: async (payload: { name?: string }) => {
    const name = payload.name ?? "world";
    return { greeting: `hello, ${name}` };
  },
});
