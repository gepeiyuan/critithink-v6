const axios = require('axios');
class ProviderError extends Error { constructor(message, status = 502) { super(message); this.status = status; } }
class Provider {
  constructor(env = process.env, http = axios) {
    this.http = http;
    this.key = env.DASHSCOPE_API_KEY;
    this.base = (env.DASHSCOPE_BASE_URL || (env.DASHSCOPE_WORKSPACE_ID ? `https://${env.DASHSCOPE_WORKSPACE_ID}.cn-beijing.maas.aliyuncs.com/api/v1` : 'https://dashscope.aliyuncs.com/api/v1')).replace(/\/$/, '');
    this.chatModel = env.CHAT_MODEL || 'qwen-plus';
    this.imageModel = env.IMAGE_MODEL || 'wanx2.1-t2i-turbo';
    this.editModel = env.IMAGE_EDIT_MODEL || 'wanx2.1-imageedit';
  }
  async call(method, endpoint, payload, asyncTask = false) {
    if (!this.key || /your.*key|replace/i.test(this.key)) throw new ProviderError('AI is not configured. Set DASHSCOPE_API_KEY in backend/.env and restart the server.', 503);
    try {
      const r = await this.http.request({method, url: `${this.base}${endpoint}`, data: payload, timeout: 60000,
        headers: {Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', ...(asyncTask ? {'X-DashScope-Async':'enable'} : {})}});
      if (r.data.code) throw new ProviderError(`The AI provider rejected this request (${r.data.code}). Check your model, region and account configuration.`);
      return r.data;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      const status = e.response?.status;
      throw new ProviderError(status === 401 || status === 403 ? 'AI authentication failed. Check the API key and region in backend/.env.' : status === 429 ? 'The AI provider is busy or your quota is exhausted. Please try again later.' : e.code === 'ECONNABORTED' ? 'The AI provider timed out. Please try again.' : 'The AI provider could not complete the request. Check the configured endpoint, model and network.', status === 429 ? 429 : 502);
    }
  }
  async chat(messages) {
    const r = await this.call('POST', '/services/aigc/text-generation/generation', {model: this.chatModel, input:{messages}, parameters:{result_format:'message'}});
    const content = r.output?.choices?.[0]?.message?.content || r.output?.text;
    if (typeof content !== 'string' || !content.trim()) throw new ProviderError('The AI provider returned an empty response. Please retry.');
    return content;
  }
  async submit({prompt, negativePrompt, size, n, reference}) {
    const edit = !!reference;
    const payload = {model: edit ? this.editModel : this.imageModel, input: edit ? {prompt, function:'description_edit', base_image_url:reference} : {prompt, ...(negativePrompt ? {negative_prompt:negativePrompt} : {})}, parameters: edit ? {n} : {n,size}};
    const r = await this.call('POST', `/services/aigc/${edit ? 'image2image' : 'text2image'}/image-synthesis`, payload, true);
    if (!r.output?.task_id) throw new ProviderError('The AI provider did not return an image task ID.');
    return r.output.task_id;
  }
  async poll(id) { return (await this.call('GET', `/tasks/${encodeURIComponent(id)}`)).output; }
  async download(url) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !['aliyuncs.com','alicdn.com'].some(d => u.hostname.endsWith('.'+d))) throw new ProviderError('The provider returned an unsupported image host.');
    const r = await this.http.get(url, {responseType:'arraybuffer', timeout:60000, maxContentLength:15*1024*1024, maxRedirects:0});
    const b=Buffer.from(r.data);
    if (b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return {buffer:b, ext:'png'};
    if (b[0]===255 && b[1]===216) return {buffer:b,ext:'jpg'};
    if(b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP') return {buffer:b,ext:'webp'};
    throw new ProviderError('The provider returned an invalid image.');
  }
}
module.exports = {Provider, ProviderError};
