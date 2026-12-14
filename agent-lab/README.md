# agent-lab

生成端的代码都在这里：即兴引擎、多 Agent 流水线、终检和评委、跑批。

## 即兴引擎（improv/）

玩家在剧情节点做出选择后，模型通过 Function Calling 自己安排查设定、写稿、送检、自评、改写和交稿。程序负责定规矩：步数和工具调用有上限，交稿前必须过一次不经过模型的终检，再过篇幅闸。

- `engine.ts`：Agent 循环、预算、终检、篇幅闸、兜底
- `tools.ts`：三个工具 `query_canon`、`check_canon_gate`、`self_evaluate`
- `brief.ts`：从设定数据组装节点输入（前情、骨架、收束指引、文风锚点）
- `cli.ts`、`stream.ts`：命令行参数解析，按字回放正文

```bash
npm run improv -- 1:1:c1-night-watch --choice "悄悄推门，跟出去看个究竟"
```

## 多 Agent 流水线（agents/）

按整章生成，用来比较不同架构：

```
章节 brief（骨架 + 必触发事件 + 文风锚点 + 真名禁用）
  → Planner（拆成节拍）
  → Writer（写正文）
  → Critic（挑问题、自评分）⇄ Reviser（改写，最多 2 轮）
  → 定稿
       ├─ eval/judge：模型评委，4 个维度（连贯、文风贴合、设定合规、吸引力）各 1–5 分
       └─ eval/gate：确定性真名检查，零泄露才算过
  → eval/runner：跑批，输出每次运行的各维分数（JSON + Markdown，写到 runs/）
```

- **L1**（`pipeline.ts`）：上面这条单写手流水线。
- **L2-b**（`pipeline-l2b.ts`）：按节拍类型把各拍分给对话、动作、描写专家分写（`router.ts`、`experts.ts`），再直接拼接（`stitch.ts`）或由编辑统一缝合（`editor.ts`）。
- **L3**（`pipeline-l3.ts`）：先用确定性规则评估章节复杂度（`assessor.ts`），简单章走 L1，复杂章走 L2-b；评审没过时，由 `decider.ts` 决定停下、重新缝合还是改写。

对比结果见 `runs/l2b-comparison.md`、`runs/l3-comparison.md`。

```bash
# runLabel 加若干 "卷:章"，--arch 选架构（l1 | l2b-concat | l2b-editor | l3）
npx tsx --env-file=agent-lab/.env agent-lab/run.ts my-run 1:1 1:2 5:34 --arch=l3
```

## 终检和评委（eval/）

- **终检**（`gate.ts`）：包装 `utils/rag/canon-checker.ts`，零模型调用、同步执行。真名不能泄露这类确定性的规则不交给模型判断。
- **评委**（`judge.ts`）：独立的系统提示词，生成用 `deepseek-v4-flash`、评委用 `deepseek-v4-pro`，减轻自己评自己的偏袒（两者仍属同一家族）。每个维度先写缺陷再打分，分数有锚点；分数缺失或不是 1–5 的整数直接报错，不静默归零。
- **评委区分度**：`eval/__tests__/judge-discrimination.real-llm.spec.ts` 拿只在某一个维度上故意改坏的稿子和原稿对照，检查评委是不是只在那个维度扣分。需要真实密钥，没有时自动跳过。

## 改进流程

1. 跑一批，得到基线报告。
2. 看哪个维度低，比如文风贴合低，就去改 Writer 的文风注入。
3. 改对应 Agent 的提示词（`agents/*.ts`）。
4. 换一个 runLabel 重跑，对比前后分数。分数涨了说明方向对，没涨就换思路。

## 配置

复制 `.env.example` 为 `.env`，填 `DEEPSEEK_API_KEY`。模型和接口地址由 `llm/client.ts` 里的常量和构造参数决定，`.env` 里只读密钥。
