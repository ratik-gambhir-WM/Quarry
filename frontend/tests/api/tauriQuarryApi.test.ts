import { testDeal, testDealInput, testMetadata } from "@/test/fixtures/deals";
import { dealStatusOptions } from "@/data/dealModel";
import { testTemplateRetrieval } from "@/test/fixtures/templateRetrieval";
import { describe, expect, it, vi } from "vitest";
import {
  createTauriQuarryApi,
  type TauriQueryPayload,
} from "@/api/tauriQuarryApi";

describe("createTauriQuarryApi", () => {
  it("retries failed slide processing through the existing desktop POST relay", async () => {
    const payload = { templateId: "template-one", stage: "classification" };
    const post = vi.fn().mockResolvedValue(payload);
    const api = createTauriQuarryApi({ delete: vi.fn(), get: vi.fn(), getPdf: vi.fn(), post, postPowerPoint: vi.fn(), postMultipart: vi.fn(), subscribeJob: vi.fn() });
    await expect(api.retryTemplateProcessing("template/one")).resolves.toEqual(payload);
    expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/templates/slide-templates/catalog/template%2Fone/retrieval/retry", {});
  });
  it.each([false, true])("reads template metadata with embeddings=%s through the desktop relay", async (includeEmbeddings) => {
    const payload = testTemplateRetrieval();
    const get = vi.fn().mockResolvedValue(payload);
    const api = createTauriQuarryApi({ delete: vi.fn(), get, getPdf: vi.fn(), post: vi.fn(), postPowerPoint: vi.fn(), postMultipart: vi.fn(), subscribeJob: vi.fn() });
    await expect(api.getTemplateRetrieval("template/one", includeEmbeddings)).resolves.toEqual(payload);
    expect(get).toHaveBeenCalledWith(`/api/v1/templates/slide-templates/catalog/template%2Fone/retrieval?metadata=true&embeddings=${includeEmbeddings}`);
  });
  it.each(["analyst", "analyst@westmonroe.com"])("sends %s through desktop login", async (identifier) => {
    const post = vi.fn().mockResolvedValue({});
    const api = createTauriQuarryApi({
      delete: vi.fn(), get: vi.fn(), getPdf: vi.fn(), post,
      postPowerPoint: vi.fn(), postMultipart: vi.fn(), subscribeJob: vi.fn(),
    });
    const input = { username: identifier, password: "a sufficiently long password" };
    await api.login(input);
    expect(post).toHaveBeenCalledWith("/api/v1/auth/login", input);
  });

  it.each(dealStatusOptions)(
    "preserves %s through create, update and read",
    async (status) => {
      const input = { ...testDealInput(), status };
      const deal = testDeal({ status, dealId: "5346b615-818b-4b25-85da-045507df2db4" });
      const response = { deal, metadata: testMetadata(deal.dealId) };
      const post = vi.fn().mockResolvedValue(response);
      const get = vi.fn().mockResolvedValue(response);
      const api = createTauriQuarryApi({
        delete: vi.fn(),
        get,
        getPdf: vi.fn(),
        post,
        postPowerPoint: vi.fn(),
        postMultipart: vi.fn(),
        subscribeJob: vi.fn(),
      });
      expect((await api.createDeal(input)).deal.status).toBe(status);
      expect(input).not.toHaveProperty("dealId");
      expect((await api.updateDeal(response.deal.dealId, { ...input, expectedRevision: response.deal.revision })).deal.status).toBe(
        status,
      );
      get.mockResolvedValue({ ...response.deal, metadata: response.metadata });
      expect((await api.getDeal(response.deal.dealId)).status).toBe(status);
      expect(post).toHaveBeenNthCalledWith(1, "/api/v1/deals", input);
      expect(post).toHaveBeenNthCalledWith(
        2,
        `/api/v1/deals/${response.deal.dealId}/update`,
        { ...input, expectedRevision: response.deal.revision },
      );
    },
  );

  it("keeps summaries upload-only through the desktop multipart relay", async () => {
    const postMultipart = vi.fn().mockResolvedValue({ summary: "Summary" });
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart,
      subscribeJob: vi.fn(),
    });
    const file = new File(["Report"], "report.txt", { type: "text/plain" });

    await expect(api.summarizeUpload([file])).resolves.toBe("Summary");
    expect(postMultipart).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/api/v1/summarize/upload",
        fields: [],
        files: [
          {
            dataBase64: "UmVwb3J0",
            fieldName: "files",
            filename: "report.txt",
            mimeType: "text/plain",
          },
        ],
      }),
    );
    for (const method of [
      "listSummaryFiles",
      "summarizePath",
      "summarizeSelected",
    ]) {
      expect(api).not.toHaveProperty(method);
    }
  });

  it("uses the versioned template preview path and preserves its response", async () => {
    const payload = {
      pagination: {
        hasNextPage: false,
        hasPreviousPage: false,
        page: 2,
        pageSize: 10,
        totalItems: 11,
        totalPages: 2,
      },
      previews: [],
    };
    const get = vi.fn().mockResolvedValue(payload);
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get,
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    await expect(api.listTemplatePreviews(2)).resolves.toEqual(payload);
    expect(get).toHaveBeenCalledWith("/api/v1/templates/previews?page=2");
  });

  it("deletes an encoded template through the desktop relay", async () => {
    const deleteRequest = vi.fn().mockResolvedValue(undefined);
    const api = createTauriQuarryApi({
      delete: deleteRequest,
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    await expect(api.deleteTemplate("template/one", 1)).resolves.toBeUndefined();
    expect(deleteRequest).toHaveBeenCalledWith(
      "/api/v1/templates/template%2Fone?expectedRevision=1",
    );
  });

  it("deletes an encoded assistant thread through the desktop relay", async () => {
    const deleteRequest = vi.fn().mockResolvedValue(undefined);
    const api = createTauriQuarryApi({
      delete: deleteRequest,
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    await expect(
      api.deleteAssistantThread("thread/one"),
    ).resolves.toBeUndefined();
    expect(deleteRequest).toHaveBeenCalledWith(
      "/api/v1/assistant/threads/thread%2Fone",
    );
  });

  it("loads and validates an encoded template through the desktop relay", async () => {
    const payload = templateDocument();
    const get = vi.fn().mockResolvedValue({ revision: 1, document: payload });
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get,
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    await expect(api.getTemplate("template/one")).resolves.toBe(payload);
    expect(get).toHaveBeenCalledWith("/api/v1/templates/template%2Fone");
  });

  it("exports presentation JSON through the explicit desktop PowerPoint relay", async () => {
    const result = {
      dataBase64: "UEsDBA==",
      fileName: "Example.pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" as const,
      warningCount: 0,
    };
    const postPowerPoint = vi.fn().mockResolvedValue(result);
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postMultipart: vi.fn(),
      postPowerPoint,
      subscribeJob: vi.fn(),
    });
    const document = templateDocument();

    await expect(api.exportPowerPoint(document)).resolves.toEqual(result);
    expect(postPowerPoint).toHaveBeenCalledWith(
      "/api/v1/templates/export",
      document,
    );
  });

  it("rejects malformed template documents returned by the desktop relay", async () => {
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn().mockResolvedValue({ revision: 1, document: { presentation: {} } }),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    await expect(api.getTemplate("example")).rejects.toThrow(
      "presentation.title must be a string",
    );
  });

  it.each(["single", "batch"] as const)(
    "imports one PPTX through the desktop %s route and normalizes an empty MIME type",
    async (importMode) => {
      const result = {
        importMode,
        importedCount: importMode === "single" ? 1 : 2,
        warningCount: 0,
      };
      const postMultipart = vi.fn().mockResolvedValue(result);
      const api = createTauriQuarryApi({
        delete: vi.fn(),
        get: vi.fn(),
        getPdf: vi.fn(),
        post: vi.fn(),
        postPowerPoint: vi.fn(),
        postMultipart,
        subscribeJob: vi.fn(),
      });
      const file = new File([new Uint8Array([1, 2, 3])], "Template.PPTX", {
        type: "",
      });

      await expect(api.importPptxTemplate(file, importMode)).resolves.toEqual(
        result,
      );

      expect(postMultipart).toHaveBeenCalledWith({
        sessionGeneration: expect.any(Number),
        fields: [],
        files: [
          {
            dataBase64: "AQID",
            fieldName: "files",
            filename: "Template.PPTX",
            mimeType:
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          },
        ],
        path: `/api/v1/templates/slide-templates/${importMode === "single" ? "import" : "batch-import"}/classified`,
      });
    },
  );

  it("sends multipart document uploads to the deal-scoped path", async () => {
    const postMultipart = vi.fn().mockResolvedValue({
      documents: [],
      failed: 0,
      skipped: 0,
      succeeded: 0,
      total: 0,
    });
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart,
      subscribeJob: vi.fn(),
    });

    await api.processDocuments("DEAL / 1", []);

    expect(postMultipart).toHaveBeenCalledWith({
      sessionGeneration: expect.any(Number),
      fields: [],
      files: [],
      path: "/api/v1/deals/DEAL%20%2F%201/documents/process",
    });
  });

  it("relays XLSX and PPTX process-file bytes without requiring a browser MIME type", async () => {
    const postMultipart = vi
      .fn()
      .mockResolvedValue({ filename: "model.xlsx", jobId: "job-1" });
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart,
      subscribeJob: vi.fn(),
    });

    await api.startProcessFile(
      "DEAL / 1",
      new File([new Uint8Array([1, 2, 3])], "model.XLSX", { type: "" }),
    );
    await api.startProcessFile(
      "DEAL / 1",
      new File([new Uint8Array([4, 5, 6])], "board.pptx", { type: "" }),
    );

    expect(postMultipart).toHaveBeenNthCalledWith(1, {
      sessionGeneration: expect.any(Number),
      fields: [],
      files: [
        {
          dataBase64: "AQID",
          fieldName: "files",
          filename: "model.XLSX",
          mimeType: "application/octet-stream",
        },
      ],
      path: "/api/v1/deals/DEAL%20%2F%201/documents/process_file",
    });
    expect(postMultipart).toHaveBeenNthCalledWith(2, {
      sessionGeneration: expect.any(Number),
      fields: [],
      files: [
        {
          dataBase64: "BAUG",
          fieldName: "files",
          filename: "board.pptx",
          mimeType: "application/octet-stream",
        },
      ],
      path: "/api/v1/deals/DEAL%20%2F%201/documents/process_file",
    });
  });

  it("sends deal metadata links through the desktop multipart relay", async () => {
    const postMultipart = vi.fn().mockResolvedValue({});
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart,
      subscribeJob: vi.fn(),
    });

    await api.saveDealMetadata("DEAL / 1", { expectedRevision: 1,
      factSheetLink: "https://example.com/fact-sheet",
      files: [],
      rlLink: "https://example.com/request-list",
      sharepointLink: null,
      sowLink: "https://example.com/sow",
    });

    expect(postMultipart).toHaveBeenCalledWith({
      sessionGeneration: expect.any(Number),
      fields: [
        { name: "expectedRevision", value: "1" },
        { name: "sharepointLink", value: "" },
        { name: "sowLink", value: "https://example.com/sow" },
        { name: "factSheetLink", value: "https://example.com/fact-sheet" },
        { name: "rlLink", value: "https://example.com/request-list" },
      ],
      files: [],
      path: "/api/v1/deals/DEAL%20%2F%201/metadata",
    });
  });

  it("uses the deal-scoped document routes for lists, PDF bytes, and raw text", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce([
        {
          displayName: "Report.pdf", fileId: "file / 1", sizeBytes: 2048,
          addedAt: "2026-11-15T12:00:00Z",
          classification: {
            primaryCategoryId: "product_architecture",
            secondaryCategoryId: "product_infrastructure",
            textTruncated: true,
          },
        },
        { fileId: "old-file", displayName: "Old.pdf", classification: null },
        {
          fileId: "no-match", displayName: "Unmatched.pdf",
          classification: { primaryCategoryId: null, secondaryCategoryId: null, textTruncated: false },
        },
      ])
      .mockResolvedValueOnce({
        fileName: "Report.pdf",
        sourceKind: "pdf",
        text: "Raw report text",
      });
    const getPdf = vi
      .fn()
      .mockResolvedValue(new Uint8Array([37, 80, 68, 70, 45]).buffer);
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get,
      getPdf,
      post: vi.fn(),
      postPowerPoint: vi.fn(),
      postMultipart: vi.fn(),
      subscribeJob: vi.fn(),
    });

    const documents = await api.listDealDocuments("DEAL / 1");
    expect(documents[0].classification).toEqual({ primaryCategoryId: "product_architecture", secondaryCategoryId: "product_infrastructure", textTruncated: true });
    expect(documents[1].classification).toBeNull();
    expect(documents[2].classification).toEqual({ primaryCategoryId: null, secondaryCategoryId: null, textTruncated: false });
    expect(documents[0].sizeBytes).toBe(2048);
    expect(documents[0].addedAt).toBe("2026-11-15T12:00:00Z");
    const pdf = await api.getDealDocumentPdf("DEAL / 1", documents[0].fileId);
    const rawText = await api.getDealDocumentText(
      "DEAL / 1",
      documents[0].fileId,
    );

    expect(get).toHaveBeenCalledWith("/api/v1/deals/DEAL%20%2F%201/documents");
    expect(getPdf).toHaveBeenCalledWith(
      "/api/v1/deals/DEAL%20%2F%201/documents/file%20%2F%201/pdf",
    );
    expect(Array.from(pdf.bytes)).toEqual([37, 80, 68, 70, 45]);
    expect(get).toHaveBeenNthCalledWith(
      2,
      "/api/v1/deals/DEAL%20%2F%201/documents/file%20%2F%201/text",
    );
    expect(rawText.text).toBe("Raw report text");
  });

  it("maps query files and isolates server events behind the desktop transport", async () => {
    const startQuery = vi.fn(
      async (
        _request: unknown,
        onPayload: (payload: TauriQueryPayload) => void,
      ) => {
        onPayload({
          event: { model: "gpt-5.5", type: "started" },
          kind: "serverEvent",
          subscriptionId: "subscription",
        });
        return vi.fn();
      },
    );
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postMultipart: vi.fn(),
      postPowerPoint: vi.fn(),
      startQuery,
      subscribeJob: vi.fn(),
    });
    const events: string[] = [];
    api.runAssistantThread(
      {
        threadId: "thread-1", userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1",
        files: [
          new File([new Uint8Array([1, 2, 3])], "image.png", {
            type: "image/png",
          }),
        ],
        prompt: "hello",
      },
      { onEvent: (event) => events.push(event.type) },
    );
    await vi.waitFor(() => expect(events).toEqual(["started"]));
    expect(startQuery.mock.calls[0][0]).toMatchObject({
      userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1",
      files: [
        { dataBase64: "AQID", filename: "image.png", mimeType: "image/png" },
      ],
      path: "/api/v1/assistant/threads/thread-1/runs",
      prompt: "hello",
    });
  });

  it("maps persisted assistant identifiers to the thread-scoped desktop stream", async () => {
    const startQuery = vi.fn(
      async (
        _request: unknown,
        onPayload: (payload: TauriQueryPayload) => void,
      ) => {
        onPayload({
          event: { response: "done", type: "completed" },
          kind: "serverEvent",
          subscriptionId: "subscription",
        });
        return vi.fn();
      },
    );
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postMultipart: vi.fn(),
      postPowerPoint: vi.fn(),
      startQuery,
      subscribeJob: vi.fn(),
    });

    api.runAssistantThread(
      {
        assistantMessageId: "assistant-1",
        fileReferences: [{ dealId: "DEAL-A", fileId: "file-1", name: "Architecture.pdf" }],
        fileScopeDealId: "DEAL-A",
        files: [new File([new Uint8Array([1, 2, 3])], "notes.txt", { type: "text/plain" })],
        model: "gpt-5.5",
        prompt: "hello",
        requestId: "assistant-1",
        threadId: "thread-1",
        userMessageId: "user-1",
      },
      { onEvent: vi.fn() },
    );

    await vi.waitFor(() => expect(startQuery).toHaveBeenCalledOnce());
    expect(startQuery.mock.calls[0][0]).toMatchObject({
      assistantMessageId: "assistant-1",
      files: [{ dataBase64: "AQID", filename: "notes.txt", mimeType: "text/plain" }],
      model: "gpt-5.5",
      path: "/api/v1/assistant/threads/thread-1/runs",
      fileReferences: [{ dealId: "DEAL-A", fileId: "file-1", name: "Architecture.pdf" }],
      fileScopeDealId: "DEAL-A",
      requestId: "assistant-1",
      userMessageId: "user-1",
    });
    expect(startQuery.mock.calls[0][0]).not.toHaveProperty("context");
  });

  it("disposes a desktop query whose terminal callback fires before startup resolves", async () => {
    const cleanup = vi.fn();
    const startQuery = vi.fn(
      async (
        _request: unknown,
        onPayload: (payload: TauriQueryPayload) => void,
      ) => {
        onPayload({
          event: { model: "gpt-5.5", type: "started" },
          kind: "serverEvent",
          subscriptionId: "subscription",
        });
        onPayload({
          event: { response: "done", type: "completed" },
          kind: "serverEvent",
          subscriptionId: "subscription",
        });
        return cleanup;
      },
    );
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postMultipart: vi.fn(),
      postPowerPoint: vi.fn(),
      startQuery,
      subscribeJob: vi.fn(),
    });

    const cancel = api.runAssistantThread(
      { threadId: "thread-1", userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1", files: [], prompt: "hello" },
      { onEvent: vi.fn() },
    );
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledOnce());
    cancel();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("disposes an active desktop query after a connection error", async () => {
    const cleanup = vi.fn();
    let deliver: ((payload: TauriQueryPayload) => void) | undefined;
    const startQuery = vi.fn(
      async (
        _request: unknown,
        onPayload: (payload: TauriQueryPayload) => void,
      ) => {
        deliver = onPayload;
        return cleanup;
      },
    );
    const api = createTauriQuarryApi({
      delete: vi.fn(),
      get: vi.fn(),
      getPdf: vi.fn(),
      post: vi.fn(),
      postMultipart: vi.fn(),
      postPowerPoint: vi.fn(),
      startQuery,
      subscribeJob: vi.fn(),
    });
    const onConnectionError = vi.fn();

    api.runAssistantThread(
      { threadId: "thread-1", userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1", files: [], prompt: "hello" },
      { onConnectionError, onEvent: vi.fn() },
    );
    await vi.waitFor(() => expect(deliver).toBeTypeOf("function"));
    deliver?.({
      kind: "connectionError",
      message: "connection closed",
      subscriptionId: "subscription",
    });

    expect(onConnectionError).toHaveBeenCalledWith("connection closed");
    expect(cleanup).toHaveBeenCalledOnce();
  });
});

function templateDocument() {
  return {
    presentation: {
      preserveElementOrder: true,
      showBranding: false,
      slides: [
        {
          backgroundColor: "FFFFFF",
          elements: [],
          height: 720,
          id: "slide-1",
          name: "Slide 1",
          width: 1280,
        },
      ],
      title: "Example",
    },
  };
}

it("relays company, aggregate updates and nullable/scoped chats with encoded paths", async () => {
  const get = vi.fn().mockResolvedValue({ companies: [], hasMore: false });
  const post = vi.fn().mockResolvedValue({});
  const api = createTauriQuarryApi({
    get,
    post,
    delete: vi.fn(),
    getPdf: vi.fn(),
    postPowerPoint: vi.fn(),
    postMultipart: vi.fn(),
    subscribeJob: vi.fn(),
  });
  const fields = {
    expectedRevision: 1,
    dealName: "Draft",
    dealCode: null,
    engagementType: "sell_side" as const,
    transactionType: "unknown" as const,
    status: "pipeline" as const,
    startDate: null,
    expectedCloseDate: null,
    actualCloseDate: null,
    engagementCompletedDate: null,
    parties: [],
    scopes: [],
  };
  await api.updateDeal("DEAL/A", fields);
  expect(post).toHaveBeenLastCalledWith(
    "/api/v1/deals/DEAL%2FA/update",
    fields,
  );
  await api.listCompanies({ query: "A & B", limit: 30, offset: 30 });
  expect(get).toHaveBeenLastCalledWith(
    "/api/v1/companies?query=A+%26+B&limit=30&offset=30",
  );
  await api.createAssistantThread(undefined, null);
  expect(post).toHaveBeenLastCalledWith("/api/v1/assistant/threads", {
    dealId: null,
  });
  await api.createAssistantThread("linked", "DEAL/A");
  expect(post).toHaveBeenLastCalledWith("/api/v1/assistant/threads", {
    threadId: "linked",
    dealId: "DEAL/A",
  });
  await api.listAssistantThreads({
    scope: "deal",
    dealId: "DEAL/A",
    after: "cursor|1",
  });
  expect(get).toHaveBeenLastCalledWith(
    "/api/v1/assistant/threads?before=cursor%7C1&scope=deal&dealId=DEAL%2FA",
  );
});
