import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
export async function connect(base: string, authorization: string) {
  const c = new Client({ name: "genie", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL("/mcp", base), {
      requestInit: { headers: { authorization } },
    }),
  );
  return {
    client: c,
    call: async (name: string, args: any = {}) => {
      const r = await c.callTool({ name, arguments: args });
      if (r.isError) throw Error((r.content as any)[0].text);
      return r.structuredContent as any;
    },
  };
}
