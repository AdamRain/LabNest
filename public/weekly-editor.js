const translateWeeklyEditor = (message, params = {}) => window.LabI18n?.t(message, params) ?? message.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(params, key) ? String(params[key]) : match);
// The editor progressively enhances the ordinary textarea. The server accepts a
// constrained document and validates attachment references independently.
(() => {
  const form = document.querySelector('form.weekly-editor');
  if (!form || !window.DataTransfer || !window.File) return;
  const textarea = form.elements.plan, shell = form.querySelector('[data-rich-shell]');
  const editor = shell?.querySelector('[data-rich-input]'), fileInput = form.elements.attachments;
  if (!textarea || !editor || !fileInput) return;
  const feedback = form.querySelector('[data-rich-feedback]');
  const format = form.elements.textFormat;
  const writing = form.querySelector('[data-weekly-writing]');
  const preview = form.querySelector('[data-weekly-preview]');
  const previewContent = form.querySelector('[data-weekly-preview-content]');
  const previewButton = form.querySelector('[data-weekly-preview-toggle]');
  const previewStatus = form.querySelector('[data-weekly-preview-status]');
  const markdownMedia = form.querySelector('[data-weekly-markdown-media]');
  const markdownImages = form.querySelector('[data-weekly-markdown-images]');
  const richNote = document.getElementById('weekly-plan-note');
  const markdownNote = document.getElementById('weekly-plan-markdown-note');
  let selectedRange = null, fileSequence = 0;
  let activeFormat = format.value;
  let initialMarkdown = null, recentMarkdown = null, recentPlain = null;
  let previewRequest = null;
  const staged = [], urls = new Set();
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
  const notify = message => { feedback.textContent = translateWeeklyEditor(message); };
  const isMarkdown = () => activeFormat === 'markdown';
  const checkCount = () => {
    if (form.querySelectorAll('input[name="retainedAttachment"]:checked').length + staged.length > 5) throw new Error('每份周报最多保留 5 个附件，请先移除文件或取消保留。');
  };
  const link = value => {
    try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
  };
  const remember = () => {
    const selection = window.getSelection();
    if (selection?.rangeCount && editor.contains(selection.anchorNode)) selectedRange = selection.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    editor.focus();
    const selection = window.getSelection();
    if (selectedRange && editor.contains(selectedRange.startContainer)) { selection.removeAllRanges(); selection.addRange(selectedRange); }
  };
  const insert = node => {
    restore();
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range && editor.contains(range.commonAncestorContainer)) {
      range.deleteContents(); range.insertNode(node); range.setStartAfter(node); range.collapse(true);
      selection.removeAllRanges(); selection.addRange(range);
    } else editor.append(node);
    remember();
  };
  function documentValue() {
    const blocks = []; let current = { type: 'paragraph', runs: [] };
    const flush = () => { if (current.runs.length) blocks.push(current); current = { type: current.type, runs: [] }; };
    function walk(node, marks = {}, list = null) {
      if (node.nodeType === Node.TEXT_NODE) {
        node.textContent.replace(/\r\n?/g, '\n').split('\n').forEach((text, index) => {
          if (index) flush();
          if (text) current.runs.push({ text, ...marks });
        });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG'].includes(node.tagName)) return;
      const tag = node.tagName;
      if (tag === 'IMG') {
        flush();
        if (node.dataset.attachmentId && /^[1-9]\d*$/.test(node.dataset.attachmentId)) blocks.push({ type: 'image', attachmentId: Number(node.dataset.attachmentId) });
        else {
          const index = staged.findIndex(file => file.key === node.dataset.uploadKey);
          if (index < 0) throw new Error('这张图片未加入附件，请删除后重新插入。');
          blocks.push({ type: 'image', uploadIndex: index });
        }
        return;
      }
      if (tag === 'BR') { flush(); return; }
      if (tag === 'UL' || tag === 'OL') {
        flush(); for (const child of node.childNodes) walk(child, marks, tag === 'UL' ? 'bullet' : 'number'); flush(); return;
      }
      const boundary = ['DIV', 'P', 'LI', 'FIGURE'].includes(tag);
      if (boundary) { flush(); current.type = tag === 'LI' ? list ?? 'bullet' : 'paragraph'; }
      const inherited = { ...marks };
      if (tag === 'B' || tag === 'STRONG') inherited.bold = true;
      if (tag === 'I' || tag === 'EM') inherited.italic = true;
      if (tag === 'A') { const href = link(node.getAttribute('href')); if (href) inherited.href = href; }
      for (const child of node.childNodes) walk(child, inherited, list);
      if (boundary) { flush(); current.type = 'paragraph'; }
    }
    for (const child of editor.childNodes) walk(child);
    flush();
    return { version: 1, blocks };
  }
  function sync() {
    const value = documentValue();
    if (isMarkdown()) {
      if (textarea.value.length > 2000) throw new Error('工作计划最多填写 2000 个字符。');
      form.elements.planRich.value = JSON.stringify({ version: 1, blocks: value.blocks.filter(block => block.type === 'image') });
      return;
    }
    const lines = value.blocks.filter(block => block.type !== 'image').map(block => block.runs.map(run => run.text).join('').trim()).filter(Boolean);
    if (lines.length > 15 || lines.join('\n').length > 2000) throw new Error('工作计划最多填写 15 项、2000 个字符。');
    form.elements.planRich.value = JSON.stringify(value);
    textarea.value = lines.join('\n');
  }
  const plainSnapshot = value => JSON.stringify(value.blocks.filter(block => block.type !== 'image'));
  function richSource(value) {
    let previous = null;
    return value.blocks.filter(block => block.type !== 'image').map(block => {
      const prefix = block.type === 'bullet' ? '- ' : block.type === 'number' ? '1. ' : '';
      const separator = previous && previous !== block.type ? '\n' : '';
      previous = block.type;
      const text = block.runs.map(run => {
        if (!run.bold && !run.italic && !run.href) return run.text;
        const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text);
        const [, leading, core, trailing] = match;
        if (!core) return run.text;
        const mark = run.bold && run.italic ? '***' : run.bold ? '**' : run.italic ? '*' : '';
        const escaped = core.replace(/[\\*_[\]`<>]/g, '\\$&');
        const marked = mark + escaped + mark;
        return leading + (run.href ? '[' + marked + '](<' + run.href + '>)' : marked) + trailing;
      }).join('');
      return separator + prefix + text;
    }).join('\n');
  }
  function planImages() {
    return [...editor.querySelectorAll('img[data-attachment-id], img[data-upload-key]')];
  }
  function renderPlanImages(target) {
    const images = planImages();
    target.replaceChildren(...images.map(image => {
      const figure = document.createElement('figure');
      figure.append(image.cloneNode());
      return figure;
    }));
    target.hidden = !images.length;
    return images.length;
  }
  function refreshMarkdownImages() {
    if (!isMarkdown()) return;
    renderPlanImages(markdownImages);
    const previewImages = previewContent.querySelector('[data-weekly-preview-images]');
    if (previewImages) {
      const hasImages = renderPlanImages(previewImages);
      const empty = previewContent.querySelector('[data-weekly-preview-empty-plan]');
      if (empty) empty.hidden = !!hasImages;
    }
  }
  function fillRichPlan(source) {
    const paragraphs = source ? source.split('\n').map(line => {
      const paragraph = document.createElement('p');
      paragraph.textContent = line;
      return paragraph;
    }) : [];
    const figures = planImages().map(image => {
      const figure = document.createElement('figure');
      figure.append(image);
      return figure;
    });
    editor.replaceChildren(...paragraphs, ...figures);
    selectedRange = null;
  }
  function setPreview(open) {
    writing.hidden = open;
    preview.hidden = !open;
    previewButton.setAttribute('aria-expanded', String(open));
    previewButton.querySelector('[data-preview-label]').hidden = open;
    previewButton.querySelector('[data-edit-label]').hidden = !open;
  }
  function showFormat() {
    const markdown = isMarkdown();
    textarea.hidden = !markdown;
    textarea.setAttribute('aria-describedby', markdown ? markdownNote.id : richNote.id);
    shell.hidden = richNote.hidden = markdown;
    markdownNote.hidden = markdownMedia.hidden = previewButton.hidden = !markdown;
    refreshMarkdownImages();
  }
  format.addEventListener('change', () => {
    previewRequest?.abort();
    previewRequest = null;
    previewButton.disabled = false;
    previewStatus.textContent = '';
    setPreview(false);
    notify('');
    try {
      if (format.value === 'markdown') {
        const value = documentValue();
        textarea.value = recentPlain === plainSnapshot(value) ? recentMarkdown : richSource(value);
        initialMarkdown = textarea.value;
      } else if (initialMarkdown === null || textarea.value !== initialMarkdown) {
        recentMarkdown = textarea.value;
        fillRichPlan(recentMarkdown);
        recentPlain = plainSnapshot(documentValue());
        notify('已保留 Markdown 原文，图文模式会将它作为普通文字。');
      }
      activeFormat = format.value;
      showFormat();
      sync();
    } catch (error) {
      format.value = activeFormat;
      notify(error.message);
    }
  });
  function previewFields() {
    const params = new URLSearchParams();
    for (const name of ['csrf', 'plan', 'reading', 'experiments', 'difficulties', 'progress']) {
      params.set(name, form.elements.namedItem(name)?.value ?? '');
    }
    return params;
  }
  previewButton.addEventListener('click', async () => {
    if (!preview.hidden) {
      setPreview(false);
      textarea.focus();
      return;
    }
    const request = new AbortController();
    const params = previewFields();
    previewRequest = request;
    previewButton.disabled = true;
    previewStatus.textContent = translateWeeklyEditor('正在生成预览…');
    try {
      const response = await fetch('/student/weekly/markdown-preview', {
        method: 'POST', body: params, redirect: 'error', signal: request.signal
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) throw new Error('Preview unavailable');
      const fragment = await response.text();
      if (request.signal.aborted || params.toString() !== previewFields().toString()) return;
      // The authenticated endpoint returns only the server-rendered preview fragment.
      previewContent.innerHTML = fragment;
      refreshMarkdownImages();
      setPreview(true);
      preview.focus();
    } catch {
      if (!request.signal.aborted) previewStatus.textContent = translateWeeklyEditor('暂时无法预览，请检查内容后重试。');
    } finally {
      if (previewRequest === request) {
        previewRequest = null;
        previewButton.disabled = false;
        if (previewStatus.textContent === translateWeeklyEditor('正在生成预览…')) previewStatus.textContent = '';
      }
    }
  });
  function syncFiles() {
    const transfer = new DataTransfer(); staged.forEach(item => transfer.items.add(item.file)); fileInput.files = transfer.files;
    fileList.replaceChildren();
    for (const item of staged) {
      const row = document.createElement('div'); row.className = 'weekly-staged-file';
      const name = document.createElement('span'); name.textContent = item.file.name;
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = translateWeeklyEditor('移除'); remove.setAttribute('aria-label', translateWeeklyEditor('移除 {name}', { name: item.file.name }));
      remove.addEventListener('click', () => {
        const index = staged.indexOf(item); if (index >= 0) staged.splice(index, 1);
        editor.querySelectorAll('img[data-upload-key]').forEach(image => { if (image.dataset.uploadKey === item.key) image.remove(); });
        if (item.url) { URL.revokeObjectURL(item.url); urls.delete(item.url); }
        syncFiles(); refreshMarkdownImages();
        try { sync(); notify(''); } catch (error) { notify(error.message); }
      });
      row.append(name, remove); fileList.append(row);
    }
  }
  function stage(files, inline) {
    const retained = form.querySelectorAll('input[name="retainedAttachment"]:checked').length;
    if (retained + staged.length + files.length > 5) { notify('每份周报最多保留 5 个附件，请先移除不需要的附件。'); return; }
    if (files.some(file => file.size > 5 * 1024 * 1024)) { notify('每个附件不能超过 5 MB。'); return; }
    if (inline && files.some(file => !imageTypes.has(file.type))) { notify('插图支持 JPG、PNG、GIF 和 WebP。'); return; }
    for (const file of files) {
      const item = { key: String(++fileSequence), file }; staged.push(item);
      if (inline) {
        const figure = document.createElement('figure'), image = document.createElement('img');
        item.url = URL.createObjectURL(file); urls.add(item.url);
        image.src = item.url; image.alt = translateWeeklyEditor('工作计划插图'); image.dataset.uploadKey = item.key;
        figure.append(image);
        if (isMarkdown()) editor.append(figure);
        else insert(figure);
      }
    }
    syncFiles(); refreshMarkdownImages();
    try { sync(); notify(inline ? '图片已插入，保存周报时一并上传。' : '附件已添加。'); } catch (error) { notify(error.message); }
  }
  const fileList = document.createElement('div'); fileList.className = 'weekly-staged-files'; fileInput.closest('label').after(fileList);
  const imagePicker = document.createElement('input'); imagePicker.type = 'file'; imagePicker.accept = 'image/jpeg,image/png,image/gif,image/webp'; imagePicker.multiple = true; imagePicker.hidden = true; shell.append(imagePicker);
  imagePicker.addEventListener('change', () => { stage(Array.from(imagePicker.files), true); imagePicker.value = ''; });
  fileInput.addEventListener('change', () => stage(Array.from(fileInput.files), false));
  shell.querySelector('[data-rich-image]').addEventListener('click', () => imagePicker.click());
  form.querySelector('[data-weekly-markdown-image]').addEventListener('click', () => imagePicker.click());
  shell.querySelectorAll('[data-rich-command]').forEach(button => {
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => {
      restore(); document.execCommand(button.dataset.richCommand, false); remember();
      try { sync(); notify(''); } catch (error) { notify(error.message); }
    });
  });
  const linkPanel = shell.querySelector('[data-rich-link-panel]'), linkUrl = shell.querySelector('[data-rich-link-url]');
  shell.querySelector('[data-rich-link]').addEventListener('click', () => { remember(); linkPanel.hidden = false; linkUrl.focus(); });
  shell.querySelector('[data-rich-link-cancel]').addEventListener('click', () => { linkPanel.hidden = true; linkUrl.value = ''; restore(); });
  shell.querySelector('[data-rich-link-apply]').addEventListener('click', () => {
    const href = link(linkUrl.value.trim()); if (!href) { notify('请填写完整的 HTTP 或 HTTPS 网址。'); return; }
    restore();
    if (window.getSelection()?.isCollapsed) {
      const anchor = document.createElement('a'); anchor.href = href; anchor.textContent = href; insert(anchor);
    } else document.execCommand('createLink', false, href);
    linkPanel.hidden = true; linkUrl.value = ''; remember();
    try { sync(); notify(''); } catch (error) { notify(error.message); }
  });
  linkUrl.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); shell.querySelector('[data-rich-link-apply]').click(); } });
  editor.addEventListener('paste', event => {
    event.preventDefault(); remember();
    const images = Array.from(event.clipboardData?.items ?? []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean);
    if (images.length) { stage(images, true); return; }
    // Paste copied web/email text without importing third-party markup or images.
    const text = event.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, text);
    remember(); try { sync(); } catch (error) { notify(error.message); }
  });
  textarea.addEventListener('paste', event => {
    if (!isMarkdown()) return;
    const images = Array.from(event.clipboardData?.files ?? []);
    if (!images.length) return;
    event.preventDefault();
    stage(images, true);
  });
  editor.addEventListener('drop', event => { event.preventDefault(); remember(); const files = Array.from(event.dataTransfer?.files ?? []); if (files.length) stage(files, true); });
  editor.addEventListener('dragover', event => event.preventDefault());
  editor.addEventListener('input', () => { remember(); try { sync(); notify(''); } catch (error) { notify(error.message); } });
  editor.addEventListener('keyup', remember); editor.addEventListener('mouseup', remember); editor.addEventListener('focus', remember);
  form.querySelectorAll('input[name="retainedAttachment"]').forEach(input => input.addEventListener('change', () => {
    if (!input.checked) editor.querySelectorAll('img[data-attachment-id]').forEach(image => { if (image.dataset.attachmentId === input.value) image.remove(); });
    refreshMarkdownImages();
    try { checkCount(); sync(); notify(''); } catch (error) { notify(error.message); }
  }));
  form.addEventListener('submit', event => {
    try { checkCount(); sync(); syncFiles(); }
    catch (error) {
      event.preventDefault(); setPreview(false); notify(error.message);
      if (isMarkdown()) textarea.focus();
      else editor.focus();
    }
  });
  if (!isMarkdown() && !editor.textContent.trim() && textarea.value) fillRichPlan(textarea.value);
  form.elements.richEditor.value = '1';
  showFormat();
  form.querySelector('label[for="weekly-plan"]').addEventListener('click', event => {
    if (!isMarkdown()) { event.preventDefault(); editor.focus(); }
  });
  window.addEventListener('pagehide', () => urls.forEach(url => URL.revokeObjectURL(url)));
})();
