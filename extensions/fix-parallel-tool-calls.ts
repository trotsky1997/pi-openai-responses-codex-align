import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

type ToolDefinition = {
	type?: unknown;
	strict?: unknown;
	[key: string]: unknown;
};

type TextOptions = {
	verbosity?: unknown;
	[key: string]: unknown;
};

type ReasoningOptions = {
	effort?: unknown;
	summary?: unknown;
	[key: string]: unknown;
};

type ResponsesMessage = {
	role?: unknown;
	content?: unknown;
	[key: string]: unknown;
};

type ResponsesPayload = {
	model?: string;
	input?: unknown;
	instructions?: unknown;
	stream?: boolean;
	include?: unknown;
	text?: unknown;
	reasoning?: unknown;
	prompt_cache_retention?: unknown;
	tools?: unknown[];
	tool_choice?: unknown;
	parallel_tool_calls?: boolean;
	[key: string]: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

function isResponsesPayload(payload: ResponsesPayload): boolean {
	return "input" in payload && payload.stream === true;
}

function mergeInclude(include: unknown): string[] {
	const values = Array.isArray(include)
		? include.filter((item): item is string => typeof item === "string")
		: [];
	return values.includes("reasoning.encrypted_content")
		? values
		: [...values, "reasoning.encrypted_content"];
}

function normalizeTextOptions(text: unknown): TextOptions {
	if (!isRecord(text)) {
		return { verbosity: "medium" };
	}

	return {
		...(text as TextOptions),
		verbosity: (text as TextOptions).verbosity ?? "medium",
	};
}

function normalizeTools(tools: unknown[]): unknown[] {
	return tools.map((tool) => {
		if (!isRecord(tool)) return tool;
		if ((tool as ToolDefinition).type !== "function") return tool;
		if ((tool as ToolDefinition).strict !== false) return tool;

		return {
			...tool,
			strict: null,
		};
	});
}

function extractInstructionText(content: unknown): string | undefined {
	if (typeof content === "string") {
		return content.trim().length > 0 ? content : undefined;
	}

	if (!Array.isArray(content)) return undefined;

	const texts = content
		.filter(
			(item) =>
				isRecord(item) && (item.type === "input_text" || item.type === "text"),
		)
		.map((item) => (typeof item.text === "string" ? item.text : ""))
		.filter((text) => text.length > 0);

	return texts.length > 0 ? texts.join("\n") : undefined;
}

function moveSystemMessagesToInstructions(
	input: unknown,
	existingInstructions: unknown,
): Pick<ResponsesPayload, "input" | "instructions"> {
	const baseInstructions =
		typeof existingInstructions === "string" &&
		existingInstructions.trim().length > 0
			? existingInstructions
			: undefined;
	if (!Array.isArray(input)) {
		return { input, instructions: baseInstructions };
	}

	const nextInput: unknown[] = [];
	const instructionParts = baseInstructions ? [baseInstructions] : [];

	for (const item of input) {
		if (!isRecord(item)) {
			nextInput.push(item);
			continue;
		}

		const message = item as ResponsesMessage;
		const isInstructionMessage =
			message.role === "developer" || message.role === "system";
		if (!isInstructionMessage) {
			nextInput.push(item);
			continue;
		}

		const text = extractInstructionText(message.content);
		if (text) {
			instructionParts.push(text);
		}
	}

	return {
		input: nextInput,
		instructions:
			instructionParts.length > 0 ? instructionParts.join("\n\n") : undefined,
	};
}

function clampCodexReasoningEffort(
	model: string | undefined,
	reasoning: unknown,
): unknown {
	if (!model || !isRecord(reasoning)) return reasoning;
	if (typeof reasoning.effort !== "string") return reasoning;

	const id = model.includes("/") ? model.split("/").pop() || model : model;
	let effort = reasoning.effort;

	if (
		(id.startsWith("gpt-5.2") ||
			id.startsWith("gpt-5.3") ||
			id.startsWith("gpt-5.4")) &&
		effort === "minimal"
	) {
		effort = "low";
	} else if (id === "gpt-5.1" && effort === "xhigh") {
		effort = "high";
	} else if (id === "gpt-5.1-codex-mini") {
		effort = effort === "high" || effort === "xhigh" ? "high" : "medium";
	}

	return {
		...reasoning,
		effort,
	};
}

function shouldDropReasoningNone(reasoning: unknown): boolean {
	if (!isRecord(reasoning)) return false;

	const value = reasoning as ReasoningOptions;
	return value.effort === "none" && value.summary === undefined;
}

export default function (pi: ExtensionAPI) {
	pi.on("before_provider_request", (event) => {
		const payload = event.payload as ResponsesPayload;

		if (!payload || typeof payload !== "object") return;
		if (!isResponsesPayload(payload)) return;

		const { input, instructions } = moveSystemMessagesToInstructions(
			payload.input,
			payload.instructions,
		);
		const nextPayload: ResponsesPayload = {
			...payload,
			input,
			instructions,
			text: normalizeTextOptions(payload.text),
			include: mergeInclude(payload.include),
			reasoning: clampCodexReasoningEffort(payload.model, payload.reasoning),
		};

		if (Array.isArray(payload.tools) && payload.tools.length > 0) {
			nextPayload.tools = normalizeTools(payload.tools);
			nextPayload.tool_choice = payload.tool_choice ?? "auto";
			nextPayload.parallel_tool_calls = true;
		}

		delete nextPayload.prompt_cache_retention;
		if (shouldDropReasoningNone(nextPayload.reasoning)) {
			delete nextPayload.reasoning;
		}
		if (nextPayload.instructions === undefined) {
			delete nextPayload.instructions;
		}

		return nextPayload;
	});
}
