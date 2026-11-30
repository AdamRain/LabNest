# 研栖 · LabNest v0.7.0

## 周报支持 Markdown 正文

- 学生可在「周报格式」选择 Markdown，使用标题、列表、粗体、表格、链接和代码块，填写时可预览整份周报。
- 保存草稿或提交时保留 Markdown 源文。再次编辑可继续修改，教师详情和学生历史版本会显示排版后的内容。
- 保留原有图文编辑和插图功能。Markdown 工作计划中的任务可在下一周勾选，标题、表格和代码块不会计入任务。
- 中文和英文界面均提供格式选择与预览入口。中英文 README 和使用手册已补充操作步骤。

从 v0.6.0 升级时，先备份并按部署说明更新代码和依赖，运行 `npm ci` 后重启服务。现有周报和附件继续使用原数据库，本次无需迁移数据库结构。

## Markdown weekly reports

- Students can choose **Markdown** under **Report format** and preview headings, lists, tables, links, and code blocks before saving.
- Drafts and revisions keep the source text. Teachers and students reviewing a version see the formatted report.
- Rich text editing and inline image uploads remain available. Markdown plan items still appear in the next week's task checklist.
- The new controls are available in Chinese and English. Follow the deployment guide to back up your data and install dependencies with `npm ci` before restarting. No database schema migration is required.
