/*---------------------------------------------------------------------------------------------
 *  SideX Language Configurations
 *  Copyright (c) Azy Ecosystem. MIT Licensed.
 *
 *  Registers the built-in language configurations from the Rust `sidex-syntax`
 *  crate with Monaco's `ILanguageConfigurationService`. This is what gives the
 *  editor per-language comment tokens (`//`, `#`, `<!-- -->`, ...), brackets,
 *  auto-closing pairs, indentation rules and folding markers — and therefore
 *  what makes Toggle Line Comment (Ctrl+/) work for a single line as well as
 *  for a multi-line selection.
 *
 *  Built-in language extensions only ship a manifest + grammar in this port;
 *  their `language-configuration.json` is never loaded by an extension host,
 *  so the configurations are provided by `syntax_get_all_language_configs`.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from '@tauri-apps/api/core';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { ILanguageConfigurationService } from '../../../../editor/common/languages/languageConfigurationRegistry.js';
import type {
	IAutoClosingPair,
	IAutoClosingPairConditional,
	IndentationRule,
	LanguageConfiguration
} from '../../../../editor/common/languages/languageConfiguration.js';
import {
	registerWorkbenchContribution2,
	WorkbenchPhase,
	type IWorkbenchContribution
} from '../../../common/contributions.js';

interface RustAutoClosingPair {
	open: string;
	close: string;
	not_in?: string[];
}

interface RustIndentRules {
	increase_indent_pattern: string;
	decrease_indent_pattern: string;
	indent_next_line_pattern?: string | null;
	unindented_line_pattern?: string | null;
}

interface RustFoldingConfig {
	markers?: { start: string; end: string } | null;
	off_side?: boolean;
}

interface RustCommentConfig {
	line_comment?: string | null;
	block_comment?: [string, string] | null;
}

interface RustLanguageConfiguration {
	id: string;
	comments?: RustCommentConfig | null;
	brackets?: [string, string][];
	auto_closing_pairs?: RustAutoClosingPair[];
	surrounding_pairs?: [string, string][];
	folding?: RustFoldingConfig | null;
	word_pattern?: string | null;
	indent_rules?: RustIndentRules | null;
}

/**
 * Language IDs that are contributed by built-in extensions but reuse the
 * behaviour of another language (embedded languages without their own file
 * extensions, or variants that share a configuration).
 */
const LANGUAGE_CONFIG_ALIASES: Record<string, string> = {
	'vue-html': 'html',
	'vue-postcss': 'css',
	'vue-sugarss': 'css',
	'dockercompose': 'yaml',
	'jsonl': 'json',
	'snippets': 'json'
};

function toRegExp(pattern: string | null | undefined): RegExp | undefined {
	if (!pattern) {
		return undefined;
	}
	try {
		return new RegExp(pattern);
	} catch {
		return undefined;
	}
}

function convertConfiguration(raw: RustLanguageConfiguration): LanguageConfiguration | undefined {
	const config: LanguageConfiguration = {};

	const lineComment = raw.comments?.line_comment ?? null;
	const blockComment = raw.comments?.block_comment ?? null;
	if (lineComment || blockComment) {
		config.comments = {
			lineComment,
			blockComment
		};
	}

	if (raw.brackets?.length) {
		config.brackets = raw.brackets.map(([open, close]) => [open, close]);
	}

	if (raw.auto_closing_pairs?.length) {
		config.autoClosingPairs = raw.auto_closing_pairs.map(
			(pair): IAutoClosingPairConditional => ({
				open: pair.open,
				close: pair.close,
				notIn: pair.not_in ?? []
			})
		);
	}

	if (raw.surrounding_pairs?.length) {
		config.surroundingPairs = raw.surrounding_pairs.map(
			([open, close]): IAutoClosingPair => ({ open, close })
		);
	}

	const wordPattern = toRegExp(raw.word_pattern);
	if (wordPattern) {
		config.wordPattern = wordPattern;
	}

	if (raw.indent_rules) {
		const increaseIndentPattern = toRegExp(raw.indent_rules.increase_indent_pattern);
		const decreaseIndentPattern = toRegExp(raw.indent_rules.decrease_indent_pattern);
		if (increaseIndentPattern && decreaseIndentPattern) {
			const indentationRules: IndentationRule = {
				increaseIndentPattern,
				decreaseIndentPattern,
				indentNextLinePattern: toRegExp(raw.indent_rules.indent_next_line_pattern) ?? null,
				unIndentedLinePattern: toRegExp(raw.indent_rules.unindented_line_pattern) ?? null
			};
			config.indentationRules = indentationRules;
		}
	}

	if (raw.folding) {
		const start = toRegExp(raw.folding.markers?.start);
		const end = toRegExp(raw.folding.markers?.end);
		config.folding = {
			offSide: raw.folding.off_side === true,
			...(start && end ? { markers: { start, end } } : {})
		};
	}

	return Object.keys(config).length ? config : undefined;
}

class SideXLanguageConfigurationContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.sidexLanguageConfiguration';

	constructor(
		@ILanguageConfigurationService private readonly languageConfigurationService: ILanguageConfigurationService,
		@ILogService private readonly logService: ILogService
	) {
		super();
		this.registerBuiltinConfigurations().catch(error => {
			this.logService.warn('[SideX] Failed to register language configurations:', error);
		});
	}

	private async registerBuiltinConfigurations(): Promise<void> {
		let rawConfigs: RustLanguageConfiguration[];
		try {
			rawConfigs = await invoke<RustLanguageConfiguration[]>('syntax_get_all_language_configs');
		} catch {
			// Running outside the Tauri shell (plain browser) — nothing to register.
			return;
		}
		if (!Array.isArray(rawConfigs) || !rawConfigs.length) {
			return;
		}

		const converted = new Map<string, LanguageConfiguration>();
		for (const raw of rawConfigs) {
			if (!raw?.id) {
				continue;
			}
			const config = convertConfiguration(raw);
			if (config) {
				converted.set(raw.id, config);
			}
		}

		let count = 0;
		const register = (languageId: string, config: LanguageConfiguration): void => {
			this._register(this.languageConfigurationService.register(languageId, config));
			count++;
		};

		for (const [languageId, config] of converted) {
			register(languageId, config);
		}
		for (const [alias, source] of Object.entries(LANGUAGE_CONFIG_ALIASES)) {
			const config = converted.get(source);
			if (config && !converted.has(alias)) {
				register(alias, config);
			}
		}

		this.logService.info(`[SideX] Registered ${count} language configurations`);
	}
}

registerWorkbenchContribution2(
	SideXLanguageConfigurationContribution.ID,
	SideXLanguageConfigurationContribution,
	WorkbenchPhase.BlockStartup
);
