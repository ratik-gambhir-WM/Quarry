import { dealStatusOptions } from "@/data/dealModel";
import { testDeal, testDealInput, testMetadata } from "@/test/fixtures/deals";
import { afterEach, describe, expect, it, vi } from "vitest";
import { httpQuarryApi } from "@/api/httpQuarryApi";
import { testTemplateRetrieval } from "@/test/fixtures/templateRetrieval";
import { clearActivityLog, getActivityLogEntries } from "@/lib/activityLog";

describe("httpQuarryApi", () => {
  it("explicitly retries a failed slide once through the versioned POST endpoint", async () => {
    const payload = { templateId: "template-one", stage: "embedding" };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload, { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(httpQuarryApi.retryTemplateProcessing("template/one")).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/templates/slide-templates/catalog/template%2Fone/retrieval/retry", expect.objectContaining({ method: "POST", body: "{}" }));
  });
  it.each([false, true])("reads template metadata with embeddings=%s using an encoded ID", async (includeEmbeddings) => {
    const payload = testTemplateRetrieval();
    clearActivityLog();
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await expect(httpQuarryApi.getTemplateRetrieval("template/one", includeEmbeddings)).resolves.toEqual(payload);
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/templates/slide-templates/catalog/template%2Fone/retrieval?metadata=true&embeddings=${includeEmbeddings}`);
    expect(getActivityLogEntries()[0]?.details).toBeUndefined();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(dealStatusOptions)(
    "preserves %s through create, update and read",
    async (status) => {
      const input = { ...testDealInput(), status };
      const deal = testDeal({ status, dealId: "5346b615-818b-4b25-85da-045507df2db4" });
      const response = { deal, metadata: testMetadata(deal.dealId) };
      const fetchMock = vi
        .fn()
        .mockImplementation(() => Promise.resolve(Response.json(response)));
      vi.stubGlobal("fetch", fetchMock);
      const api = httpQuarryApi;
      expect((await api.createDeal(input)).deal.status).toBe(status);
      expect(input).not.toHaveProperty("dealId");
      expect((await api.updateDeal(response.deal.dealId, { ...input, expectedRevision: response.deal.revision })).deal.status).toBe(
        status,
      );
      fetchMock.mockResolvedValue(
        Response.json({ ...response.deal, metadata: response.metadata }),
      );
      expect((await api.getDeal(response.deal.dealId)).status).toBe(status);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).status).toBe(status);
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).status).toBe(status);
    },
  );

  it("keeps summaries upload-only through the versioned multipart route", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ summary: "Summary" }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["Report"], "report.txt", { type: "text/plain" });

    await expect(httpQuarryApi.summarizeUpload([file])).resolves.toBe(
      "Summary",
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/summarize/upload");
    expect(init.method).toBe("POST");
    expect(init.body.getAll("files")).toEqual([file]);
    for (const method of [
      "listSummaryFiles",
      "summarizePath",
      "summarizeSelected",
    ]) {
      expect(httpQuarryApi).not.toHaveProperty(method);
    }
  });

  it("uses the versioned API contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("[]", {
        headers: { "content-type": "application/json" },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await httpQuarryApi.listDeals();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/deals",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("encodes and preserves template preview pages", async () => {
    const payload = {
      pagination: {
        hasNextPage: false,
        hasPreviousPage: false,
        page: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
      },
      previews: [
        {
          contentType: "image/png",
          dataUrl: "data:image/png;base64,dGVtcGxhdGU=",
          height: 900,
          previewUrl: "/templates/example/preview",
          templateId: "example",
          width: 1600,
        },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);

    await expect(httpQuarryApi.listTemplatePreviews(1)).resolves.toEqual(
      payload,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/templates/previews?page=1",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("deletes an encoded template through the versioned API", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      httpQuarryApi.deleteTemplate("template/one", 1),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/templates/template%2Fone?expectedRevision=1", {
      method: "DELETE",
      headers: expect.any(Headers),
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  it("deletes an encoded assistant thread through the versioned API", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      httpQuarryApi.deleteAssistantThread("thread/one"),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/assistant/threads/thread%2Fone",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("loads and validates an encoded template document", async () => {
    const payload = templateDocument();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ revision: 1, document: payload }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(httpQuarryApi.getTemplate("template/one")).resolves.toEqual(
      payload,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/templates/template%2Fone",
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("exports the current presentation as a validated PowerPoint download", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(bytes, {
        headers: {
          "content-disposition": 'attachment; filename="Example.pptx"',
          "content-type":
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "x-powerpoint-warning-count": "1",
        },
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const document = templateDocument();

    await expect(httpQuarryApi.exportPowerPoint(document)).resolves.toEqual({
      dataBase64: "UEsDBA==",
      fileName: "Example.pptx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      warningCount: 1,
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/templates/export", {
      body: JSON.stringify(document),
      headers: expect.any(Headers),
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  it("rejects an export response with an unsafe filename", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([0x50, 0x4b]), {
          headers: {
            "content-disposition": 'attachment; filename="../escape.pptx"',
            "content-type":
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "x-powerpoint-warning-count": "0",
          },
        }),
      ),
    );

    await expect(
      httpQuarryApi.exportPowerPoint(templateDocument()),
    ).rejects.toThrow("invalid PowerPoint filename");
  });

  it("rejects malformed template documents at the browser adapter boundary", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ revision: 1, document: { presentation: {} } })),
    );

    await expect(httpQuarryApi.getTemplate("example")).rejects.toThrow(
      "presentation.title must be a string",
    );
  });

  it.each(["single", "batch"] as const)(
    "imports one PPTX through the classified %s endpoint",
    async (importMode) => {
      const result = { importMode, importedCount: importMode === "single" ? 1 : 3, warningCount: 0 };
      const fetchMock = vi.fn().mockResolvedValue(Response.json({}, { status: 201, headers: {
        "x-template-id": "template-one", "x-template-preview-status": "ready",
        "x-imported-template-count": "3", "x-powerpoint-warning-count": "0",
      }}));
      vi.stubGlobal("fetch", fetchMock);
      const file = new File(["presentation"], "template.pptx", { type: "" });
      await expect(httpQuarryApi.importPptxTemplate(file, importMode)).resolves.toEqual(result);
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/templates/slide-templates/${importMode === "single" ? "import" : "batch-import"}/classified`,
        expect.objectContaining({ body: file, method: "POST" }),
      );
      const request = fetchMock.mock.calls[0][1] as RequestInit;
      expect(new Headers(request.headers).get("Content-Type")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    },
  );

  it("treats an invalid saved-import acknowledgement as uncertain and never retries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(httpQuarryApi.importPptxTemplate(new File(["pptx"], "deck.pptx"), "batch"))
      .rejects.toThrow("Template import could not be confirmed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("saves the core deal and optional metadata through two separate requests", async () => {
    const input = testDealInput();
    const deal = testDeal();
    const metadata = testMetadata();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ deal, metadata }, { status: 201 }))
      .mockResolvedValueOnce(
        Response.json({
          deal,
          extraction: { keyQuestions: [] },
          files: [],
          metadata,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const created = await httpQuarryApi.createDeal(input);
    await httpQuarryApi.saveDealMetadata(created.deal.dealId, { expectedRevision: 1,
      factSheetLink: "https://example.com/fact-sheet",
      files: [],
      rlLink: "https://example.com/request-list",
      sharepointLink: "https://northwind.sharepoint.com/sites/acme",
      sowLink: "https://example.com/sow",
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/deals",
      expect.objectContaining({ body: JSON.stringify(input), method: "POST" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/deals/DEAL-000184/metadata",
      expect.objectContaining({ body: expect.any(FormData), method: "POST" }),
    );
    const metadataForm = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(Object.fromEntries(metadataForm.entries())).toEqual({
      expectedRevision: "1",
      factSheetLink: "https://example.com/fact-sheet",
      rlLink: "https://example.com/request-list",
      sharepointLink: "https://northwind.sharepoint.com/sites/acme",
      sowLink: "https://example.com/sow",
    });
  });

  it("uses the authoritative deal path for document uploads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        documents: [],
        failed: 0,
        skipped: 0,
        succeeded: 0,
        total: 0,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await httpQuarryApi.processDocuments("DEAL / 1", []);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/deals/DEAL%20%2F%201/documents/process",
      expect.objectContaining({ body: expect.any(FormData), method: "POST" }),
    );
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect((request.body as FormData).get("userId")).toBeNull();
  });

  it("preserves XLSX and PPTX names and bytes through the process-file form", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          Response.json(
            { filename: "model.xlsx", jobId: "job-1" },
            { status: 202 },
          ),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const files = [
      new File([new Uint8Array([1, 2, 3])], "model.XLSX", { type: "" }),
      new File([new Uint8Array([4, 5, 6])], "board.pptx", { type: "" }),
    ];

    for (const file of files) {
      await httpQuarryApi.startProcessFile("DEAL / 1", file);
    }

    for (const [index, file] of files.entries()) {
      const request = fetchMock.mock.calls[index][1] as RequestInit;
      expect(fetchMock.mock.calls[index][0]).toBe(
        "/api/v1/deals/DEAL%20%2F%201/documents/process_file",
      );
      const uploaded = (request.body as FormData).get("files");
      expect(uploaded).toBeInstanceOf(File);
      const uploadedFile = uploaded as File;
      expect(uploadedFile.name).toBe(file.name);
      expect(
        Array.from(new Uint8Array(await uploadedFile.arrayBuffer())),
      ).toEqual(Array.from(new Uint8Array(await file.arrayBuffer())));
    }
  });

  it("lists stored deal documents and reads PDF bytes and raw text", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.4\npreview");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json([{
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
        }]),
      )
      .mockResolvedValueOnce(
        new Response(pdfBytes, {
          headers: { "content-type": "application/pdf" },
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          fileName: "Report.pdf",
          sourceKind: "pdf",
          text: "Raw report text",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const documents = await httpQuarryApi.listDealDocuments("DEAL / 1");
    expect(documents[0].classification).toEqual({ primaryCategoryId: "product_architecture", secondaryCategoryId: "product_infrastructure", textTruncated: true });
    expect(documents[1].classification).toBeNull();
    expect(documents[2].classification).toEqual({ primaryCategoryId: null, secondaryCategoryId: null, textTruncated: false });
    expect(documents[0].sizeBytes).toBe(2048);
    expect(documents[0].addedAt).toBe("2026-11-15T12:00:00Z");
    const pdf = await httpQuarryApi.getDealDocumentPdf(
      "DEAL / 1",
      documents[0].fileId,
    );
    const rawText = await httpQuarryApi.getDealDocumentText(
      "DEAL / 1",
      documents[0].fileId,
    );

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/deals/DEAL%20%2F%201/documents",
      expect.objectContaining({ redirect: "error" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/deals/DEAL%20%2F%201/documents/file%20%2F%201/pdf",
      expect.objectContaining({ redirect: "error" }),
    );
    expect(pdf.mimeType).toBe("application/pdf");
    expect(Array.from(pdf.bytes)).toEqual(Array.from(pdfBytes));
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/v1/deals/DEAL%20%2F%201/documents/file%20%2F%201/text",
      expect.objectContaining({ redirect: "error" }),
    );
    expect(rawText.text).toBe("Raw report text");
  });

  it("posts thread identifiers without client history and delivers query events before completion", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: started\ndata: {"type":"started","model":"gpt-5.5"}\n\nevent: delta\ndata: {"type":"delta","delta":"hi"}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'event: completed\ndata: {"type":"completed","response":"hi"}\n\n',
          ),
        );
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(stream, {
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const events: string[] = [];

    httpQuarryApi.runAssistantThread(
      {
        threadId: "thread-1", userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1",
        files: [],
        prompt: "  next  ",
      },
      { onEvent: (event) => events.push(event.type) },
    );
    await vi.waitFor(() =>
      expect(events).toEqual(["started", "delta", "completed"]),
    );

    const request = fetchMock.mock.calls[0][1] as RequestInit;
    const form = request.body as FormData;
    expect(form.get("prompt")).toBe("  next  ");
    expect(form.has("context")).toBe(false);
    expect(form.get("userMessageId")).toBe("user-1");
    expect(fetchMock.mock.calls[0][0]).toContain("/api/v1/assistant/threads/thread-1/runs");
  });

  it("sends the selected model and files through saved chat multipart", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: started\ndata: {"type":"started","model":"gpt-5.5"}\n\nevent: completed\ndata: {"type":"completed","response":"Done"}\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, { headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["Test attachment"], "notes.txt", { type: "text/plain" });
    const handlers = { onEvent: vi.fn() };
    httpQuarryApi.runAssistantThread({
      assistantMessageId: "assistant-1", userMessageId: "user-1", requestId: "assistant-1", threadId: "thread-1",
      files: [file], fileReferences: [{ dealId: "DEAL-A", fileId: "file-1", name: "Architecture.pdf" }], fileScopeDealId: "DEAL-A", model: "gpt-5.5", prompt: "Review these notes",
    }, handlers);
    await vi.waitFor(() => expect(handlers.onEvent).toHaveBeenCalledWith({ type: "completed", response: "Done" }));
    const form = (fetchMock.mock.calls[0][1] as RequestInit).body as FormData;
    expect(form.get("fileReferences")).toBe(JSON.stringify([{ dealId: "DEAL-A", fileId: "file-1", name: "Architecture.pdf" }]));
    expect(form.get("fileScopeDealId")).toBe("DEAL-A");
    expect(form.get("model")).toBe("gpt-5.5");
    expect(form.get("prompt")).toBe("Review these notes");
    const uploaded = form.get("files") as File;
    expect(uploaded.name).toBe("notes.txt");
    expect(await uploaded.text()).toBe("Test attachment");
    expect(form.has("context")).toBe(false);
  });

  it("closes the response stream as soon as a terminal query event arrives", async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: started\ndata: {"type":"started","model":"gpt-5.5"}\n\n' +
              'event: completed\ndata: {"type":"completed","response":"done"}\n\n',
          ),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(stream, {
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );

    httpQuarryApi.runAssistantThread(
      { threadId: "thread-1", userMessageId: "user-1", assistantMessageId: "assistant-1", requestId: "assistant-1", files: [], prompt: "hello" },
      { onEvent: vi.fn() },
    );

    await vi.waitFor(() => expect(cancelled).toBe(true));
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

it("maps company lookup, complete deal replacement, and nullable chat scopes through HTTP", async () => {
  const company = { companyId: "company/id" };
  const fetchMock = vi
    .fn()
    .mockImplementation(() => Promise.resolve(Response.json(company)));
  vi.stubGlobal("fetch", fetchMock);
  try {
    const input = testDealInput();
    await httpQuarryApi.createCompany({
      name: "Same Name",
      website: null,
      industry: null,
      description: null,
    });
    await httpQuarryApi.listCompanies({
      query: "A & B",
      limit: 30,
      offset: 30,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/companies?query=A+%26+B&limit=30&offset=30",
      expect.objectContaining({ redirect: "error" }),
    );
    await httpQuarryApi.updateDeal("DEAL/A", { expectedRevision: 1,
      ...input,
      parties: [],
      scopes: [],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/deals/DEAL%2FA/update",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ expectedRevision: 1, ...input }) }),
    );
    await httpQuarryApi.createAssistantThread("linked", "DEAL/A");
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/assistant/threads",
      expect.objectContaining({
        body: JSON.stringify({ threadId: "linked", dealId: "DEAL/A" }),
      }),
    );
    await httpQuarryApi.listAssistantThreads({
      scope: "deal",
      dealId: "DEAL/A",
      after: "cursor|1",
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/assistant/threads?before=cursor%7C1&scope=deal&dealId=DEAL%2FA",
      expect.objectContaining({ redirect: "error" }),
    );
    await httpQuarryApi.createAssistantThread(undefined, null);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/v1/assistant/threads",
      expect.objectContaining({ body: JSON.stringify({ dealId: null }) }),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
