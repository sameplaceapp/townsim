const fs = require('fs');

class LLMClient {
  constructor(config, budget) {
    this.budget = budget;
    this.baseUrl = process.env.LLM_BASE_URL || 'http://localhost:11434/v1';
    this.model = process.env.LLM_MODEL || 'llama3';
    if (process.env.LLM_API_KEY_FILE !== undefined) {
      try {
        this.apiKey = fs.readFileSync(process.env.LLM_API_KEY_FILE, 'utf8').trim();
      } catch (err) {
        const code = typeof err.code === 'string' && /^[A-Z0-9_]+$/.test(err.code) ? ` (${err.code})` : '';
        throw new Error(`Unable to read configured LLM_API_KEY_FILE${code}`);
      }
    } else {
      this.apiKey = process.env.LLM_API_KEY || '';
    }
    this.maxTokens = config.llm.maxTokens;
    this.temperature = config.llm.temperature;
    this.timeout = config.llm.timeout;
    this.maxRetries = config.llm.maxRetries;
    // Safe, process-local diagnostics: never retain prompts, responses or keys.
    this.diagnostics = { attempts: 0, responses: 0, failures: 0,
      lastAttemptAt: null, lastResponseAt: null, lastFailure: null };
  }

  async complete(systemPrompt, userPrompt) {
    const url = `${this.baseUrl}/chat/completions`;
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      max_tokens: this.maxTokens,
      temperature: this.temperature
    };

    const headers = {
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://townsim.local',
      'X-Title': 'TownSim'
    };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      let timeoutId;
      let status = null;
      let readingJson = false;
      let providerError = false;
      try {
        if (!this.budget.reserve()) return null;
        this.diagnostics.attempts++;
        this.diagnostics.lastAttemptAt = new Date().toISOString();
        const controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), this.timeout);

        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal
        });
        status = response.status ?? null;

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`LLM API error ${response.status}: ${errText}`);
        }

        readingJson = true;
        const data = await response.json();
        if (!data || typeof data !== 'object') throw new Error('Invalid LLM response');
        if (data.error) {
          providerError = true;
          throw new Error('LLM provider returned an error response');
        }
        clearTimeout(timeoutId);
        this.diagnostics.responses++;
        this.diagnostics.lastResponseAt = new Date().toISOString();
        const message = data.choices?.[0]?.message?.content;
        const content = typeof message === 'string' ? message : '';
        const usage = data.usage || {};

        return {
          content,
          tokensIn: usage.prompt_tokens || 0,
          tokensOut: usage.completion_tokens || 0
        };
      } catch (err) {
        clearTimeout(timeoutId);
        this.diagnostics.failures++;
        const type = err.name === 'AbortError' ? 'timeout' :
          status !== null && (status < 200 || status >= 300) ? 'http_error' :
          providerError ? 'provider_error' :
          readingJson ? 'invalid_response' : 'connection_error';
        this.diagnostics.lastFailure = { type, status: type === 'http_error' ? status : null,
          at: new Date().toISOString() };
        if (err.name === 'AbortError') {
          console.warn(`LLM timeout (attempt ${attempt + 1}/${this.maxRetries})`);
        } else {
          const message = String(err.message || err);
          console.warn(`LLM error (attempt ${attempt + 1}/${this.maxRetries}):`,
            this.apiKey ? message.split(this.apiKey).join('[REDACTED]') : message);
        }
        if (attempt < this.maxRetries - 1) {
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    }

    return null;
  }
}

module.exports = { LLMClient };
