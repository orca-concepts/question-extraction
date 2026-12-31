# Test of two new fields

30 papers, 125 answers, $1.52. Failed: none.

A field is kept only if at least a third of the papers state it, and at least 9 in 10 of those checked by hand are right.

| Stated by | Papers |
|---|---|
| Models | 29 of 30 (97%) |
| Datasets | 25 of 30 (83%) |
| Repeated runs | 6 of 30 (20%) |
| What the authors expected | 12 of 30 (40%) |

Answers with a name or quotation that is not in the paper's text: 22 of 125.

## Neural Networks Are Already Clean
gf-2026-already-clean

**c2166** Are polysemantic neurons in image and language models better explained by arbitrary packing of unrelated things (superposition) or by local, recursive generalization?
Answer (dispute): The cat-and-car neuron groups objects by a shared V shape, and the car-dog circuit reflects shared pose. Neurons grow into adjacent territory during training, and squeezed layers coarsen. The author judges generalization the likelier explanation for most polysemanticity, with hedged confidence.
- Evidence: 4 models
  - models: InceptionV1; ConvNeXt; DINOv2; Qwen3-32B
- Expected (not as expected): The author expected agents studying language neurons to hit intractable feature fragments in superposition, but the neurons resolved to simple explanations.
  - "I expected them to run into intractable feature fragments in superposition."

**c2167** Is the uninterpretable last layer of InceptionV1 caused by architecture and weak visualization tools rather than by neurons running out of room?
Answer (direct): A parameter-matched ConvNeXt with residual connections and LayerNorm had about 99% of last-layer neurons interpretable. Better visualization alone raised InceptionV1 from roughly 5% to about 50%, and retraining with modern regularization gave about 70%.
- Evidence: 2 models, 1 dataset
  - models: InceptionV1; ConvNeXt
  - datasets: ImageNet

**c2168** What fraction of neurons in language models have one main interpretable function, and how does this compare with earlier automated-interpretability estimates?
Answer (dispute): Preliminary Qwen3-32B audits suggest about 90% of neuron poles have one main job, about 7% two related jobs, and 2-4% are not yet understood. About 70% of GPT-2 XL neurons look roughly like one thing, but only about 5% are pristine, and the earlier project's count was of clean neurons on a different metric.
- Evidence: 2 models
  - models: Qwen3-32B; GPT-2 XL

**c2169** Do sparse autoencoders trained on image-model layers recover building blocks that the layer's own neurons lack?
Answer (dispute): No such blocks were found: most dictionary activity was near-copies of single neurons, and added features were loose groupings of existing neurons. Autoencoder curve features decomposed into existing curve neurons, and an autoencoder on a squeezed layer did not recover clean curve detectors.
- Evidence: 2 models, 1 dataset
  - models: InceptionV1; ConvNeXt
  - datasets: ImageNet

**c2170** Do the weak activations of neurons in image and language models carry hidden features unrelated to the neuron's main function?
Answer (partial): In one medium ConvNeXt, removing the weakest 75% of activations changed accuracy from 72% to 71%, mostly in near-tie cases. Hand-traced weak firings in language neurons were usually related, but this is spot-check evidence only.
- Evidence: 3 models, 1 dataset
  - models: ConvNeXt; Qwen3-32B; Qwen3.6-35B-A3B
  - datasets: ImageNet

**c2171** Can attribution graphs built from a language model's own MLP neurons reproduce circuits previously found with replacement-model transcoder features?
Answer (method): In Qwen3-32B, a neuron-level graph for the medical diagnosis prompt largely matched the transcoder-feature circuit, with some correspondences only partial, and ablating four hub neurons shifted the answer. Similar readable, ablatable neuron graphs appeared for other prompts and a trillion-parameter model.
- Evidence: 2 models
  - models: Qwen3-32B; Kimi-K3

**c2172** Can explanations of language-model neurons be tested by having a second agent write strongly activating examples and near misses from the explanation alone?
Answer (method): Across 183 Qwen3-32B neurons, new examples written from explanations fired the neurons strongly 76% of the time versus 11% for near misses. Texts for deliberately distant concepts fired them about 1% of the time.
- Evidence: 1 model
  - models: Qwen3-32B

**c2173** Does narrowing a convolutional network's residual stream produce interference or interleaved packing of features?
Answer (partial): Narrowing the stream four and eight times lowered accuracy from 72% to 60% and 39%. Maps and neuron reads and writes looked similar but noisier, with no clever interleaving seen.
- Evidence: 1 model, 1 dataset
  - models: ConvNeXt
  - datasets: ImageNet

**c2174** When a vision network is trained to give a nonsensical label to one image, does it build a separate isolated feature or reuse existing circuits?
Answer (direct): Teaching the medium ConvNeXt (7.06M parameters) that an umbrella photo is a bee shifted the answer by switching routes: umbrella neurons faded and existing bee neurons turned on, mostly in the last three blocks. No isolated hidden feature appeared.
- Evidence: 1 model, 1 dataset
  - models: ConvNeXt
  - datasets: ImageNet

**c2175** In toy models with correlated input groups and a hidden neuron layer, do related inputs share representations instead of being packed independently?
Answer (direct): With correlated input groups and hidden neurons, related inputs grew onto shared neurons. Higher input density pushed the toy toward PCA-like solutions that combine related inputs.
- Evidence: nothing stated

**c2176** Does the gate-and-value structure of SwiGLU language-model neurons create a double-negative regime that makes some neurons' top activations misleading?
Answer (direct): For about 4% of Qwen3-32B neurons, top activations come from both gate and value being negative, a small sign-flipped leak. Separating the regimes reveals the neuron's real job; ablating these across the network raised most benchmarks but lowered some reasoning ones.
- Evidence: 1 model
  - models: Qwen3-32B

## Neuron-Based Attention Might Just Work
gf-2026-neuron-based-attention

**c2260** Can a language model with sparse ReLU neurons in every layer's query and key projections keep near-original capabilities, with the rest of the model frozen?
Answer (partial): In Inkling-2 Mini with 256 neurons per head, next-token KL was about 0.05 nats on ordinary text and 0.09 on reasoning traces. Four of eight benchmarks came within about 2 points of the original, while MMLU-Pro and GPQA Diamond dropped 4.8 and 8.6 points, mainly from overlong reasoning.
- Evidence: 1 model, 8 datasets
  - models: Inkling-2 Mini
  - datasets: GSM8K; HumanEval; TriviaQA; IFEval; MMLU-Pro; GPQA Diamond; MATH-500; RULER
- Expected (not as expected): The authors expected to pay a substantial price in capability for interpretable QK attention neurons, but the cost was smaller than expected.
  - "We expected to pay a substantial price for interpretable QK attention neurons, but we’ve been pleasantly surprised."

**c2261** Do individual query, key and value-output attention neurons in a language model with neuron-based attention have human-recognizable meanings, and what do they compose into (e.g. induction heads)?
Answer (direct): Most query and key neurons have recognizable meanings when they fire strongly, and they can be read in pairs. Removing one query neuron sharply cut a specific attention link. One induction head had neuron groups for letters, word pieces, content words, small words and punctuation.
- Evidence: 1 model
  - models: Inkling-2 Mini

**c2262** How sparse are attention neurons, and how much do weakly activating neurons matter to model predictions compared with how well they can be interpreted?
Answer (direct): About 12 of 256 query neurons and 15 of 256 key neurons fire per word, and 3–4% of them account for 90% of what is written. For query and key neurons, removing weak activations hurts the model about half as much as removing random activations of equal total magnitude.
- Evidence: 1 model
  - models: Inkling-2 Mini

**c2263** Does a per-head neuron layer with a firing-rate cap, trained locally, outperform other sparse query-key dictionaries on fidelity, circuit cleanliness and seed reproducibility, in layer 12 of Qwen3-1.7B?
Answer (direct): Against QK transcoders, end-to-end TopK, head-isolated TopK, raw SAEs and MOLT, the capped method had lower next-token KL, fully pair-based scores, low cancellation and higher seed stability. Head-Isolated TopK had fewer positive pairs per edge.
- Evidence: 1 model, 2 runs
  - models: Qwen3-1.7B
  - runs: "repeated the experiment with two independent random seeds"
- Expected (as expected): The authors had not expected that a few very dense neurons would do much of the work in the baseline sparse dictionaries.
  - "In doing this, we ran into something we hadn’t quite expected."

**c2264** Does the linear attention in Gated DeltaNet layers of Qwen3.5-2B already provide interpretable query-key and output-value neurons without any retraining?
Answer (partial): In a few examples, single query-key neurons and output-value neurons had legible roles, such as am/pm prediction and gendered pronouns, and interventions changed predictions as expected. Most pairs were less clear.
- Evidence: 1 model
  - models: Qwen3.5-2B

## A Toy Model of Mechanistic (Un)Faithfulness
tc-2025-faithfulness-toy-model

**c2131** Can a transcoder trained on a one-layer absolute-value model learn a mechanism the original model lacks, such as memorizing a repeated training datapoint?
Answer (direct): Yes. When one datapoint is repeated in training and activations are regularized for sparsity, the transcoder forms a feature that fires on that datapoint and reproduces it, though the model has no such mechanism. The effect depends on repetition times sparsity pressure.
- Evidence: nothing stated

**c2132** Does adding a penalty for mismatch between transcoder and MLP Jacobians remove memorization features from transcoders in a toy absolute-value model with a repeated datapoint?
Answer (direct): In this toy example it largely removes the datapoint feature and the memorization metric drops, though features for the repeated point's dimensions end up somewhat rotated. The authors caution it is not an ideal solution and that transcoders may game gradients.
- Evidence: nothing stated

**c2133** Can the memorization and mapping of learned transcoder features onto ideal circuits be measured with a memorization score and compressed-sensing decomposition against a library of ideal circuits?
Answer (method): The note defines a memorization score as a feature's excess explanation of the repeated point beyond its constituent dimensions, calling it a crude but useful starting point. It also decomposes transcoder features onto ideal ReLU and memorization circuits via compressed sensing, which showed clean features without repetition and a datapoint feature with it.
- Evidence: nothing stated

**c2134** Should a transcoder's Jacobian be matched exactly to the original layer's Jacobian when the original model represents features in superposition?
Answer (theoretical): The authors argue that superposition may blur the Jacobian, producing a tail of small singular values that need not be modeled, so exact matching may not be desirable. This is a naive, informal argument without experiments.
- Evidence: nothing stated

## Negative Results for SAEs On Downstream Tasks and Deprioritising SAE Research (GDM Mech Interp Team Progress Update #2)
af-2025-gdm-negative-results-saes

**c2113** Do probes built on sparse autoencoder latents match dense linear probes at out-of-distribution detection of harmful user intent in Gemma 2 9B IT?
Answer (direct): No. Dense linear probes were near-perfect, including out of distribution. Sparse autoencoder probes generalised worse out of distribution, though the best finetuned single-latent probe came close in some cases.
- Evidence: 1 model, 4 datasets
  - models: Gemma 2 9B IT
  - datasets: HarmBench; Alpaca; OR-Bench; advbench
- Expected (not as expected): They expected SAE probes, especially single or few-feature ones, to beat linear probes out of distribution, though not in distribution.
  - "Initially, we expected that SAE based probes would not outperform linear probes on in-distribution data, but we expected that they might have an advantage out of distribution"
- NOT FOUND IN THE TEXT: dataset "OR-Bench"

**c2114** Does training or finetuning sparse autoencoders on chat data improve their probing performance on a Gemma 2 chat model, and does the training recipe matter?
Answer (partial): Chat-data retraining or finetuning improved probing but closed only about half the gap to dense probes. Variants like latent resampling or adding probe data gave no statistically significant differences, possibly due to setup noise.
- Evidence: 1 model, 4 datasets
  - models: Gemma 2 9B IT
  - datasets: HarmBench; Alpaca; OR-Bench; advbench
- Expected (partly): They hypothesised that SAEs trained on pretraining data lacked chat-specific features, so chat rollouts in training would help.
  - "We hypothesised that this task was fairly chat-specific, but possibly the lack of chat rollouts in the training data meant that the SAEs would have failed to capture chat-specific features."
- NOT FOUND IN THE TEXT: dataset "OR-Bench"

**c2115** Can sparse autoencoder latents help find spurious correlations in labelled datasets, compared with relying on linear probes?
Answer (direct): Inspecting latents with large mean differences between classes revealed spurious formatting cues, such as a question-mark feature, in the Alpaca versus HarmBench data. It is unclear whether this would have been found otherwise; other work suggests similar results from other methods.
- Evidence: 1 model, 2 datasets
  - models: Gemma 2 9B IT
  - datasets: HarmBench; Alpaca

**c2116** Can a quadratic penalty on latent firing frequency remove high-frequency latents from JumpReLU sparse autoencoders without large reconstruction cost?
Answer (method): Largely yes: the penalty nearly eliminated latents firing on over 10% of tokens, with slightly worse reconstruction at fixed L0. Frequency-weighted autointerp was neutral to better than standard JumpReLU, though the authors are unsure it is a net improvement.
- Evidence: 1 model
  - models: Gemma 2 9B IT

**c2117** Is a uniform average of per-latent autointerp scores a misleading measure of sparse autoencoder interpretability compared with weighting by latent firing frequency?
Answer (theoretical): Argued yes by a constructed pathological SAE with many bigram latents, which scores well uniformly but poorly when frequency-weighted. Comparisons across SAE types showed clearer patterns under frequency weighting than uniform weighting.
- Evidence: 1 model
  - models: Gemma 2 9B IT

## Insights on Crosscoder Model Diffing
tc-2025-crosscoder-diffing

**c2104** Can reserving a small set of weight-shared features with a reduced sparsity penalty make model-exclusive crosscoder features more monosemantic and interpretable when diffing language models?
Answer (method): In a base vs helpful-only diff and a helpful-only vs sleeper-agent diff, most exclusive features became monosemantic and tracked expected behavior; about 90% of sleeper-agent exclusive features matched expected behavior. Evidence is qualitative and preliminary.
- Evidence: 3 models
  - models: smaller Claude 3 Sonnet-like base model; helpful-only variant; SAY HATE sleeper agent

**c2105** Why are model-exclusive features in crosscoder diffing denser and more polysemantic than shared features, and does competition for limited feature capacity explain it in toy models?
Answer (direct): In real model diffs, exclusive features were about an order of magnitude denser than shared ones. In toy models, exclusive features were denser when learnable features were similar in number to or fewer than ground-truth features, suggesting competition for capacity.
- Evidence: 2 models
  - models: smaller Claude 3 Sonnet-like base model; helpful-only fine-tuned model
- Expected (not as expected): The authors did not expect exclusive crosscoder features to be more polysemantic and dense than shared features.
  - "we investigate an unexpected phenomenon in crosscoder model diffing : features that are exclusive to one model tend to be more polysemantic and dense in their activations"
- NOT FOUND IN THE TEXT: model "helpful-only fine-tuned model"

**c2106** What explains the near-equal numbers of model-exclusive features found for the two models in crosscoder diffing of a base and a fine-tuned model?
Answer (partial): A toy model did not reproduce the symmetry, and pretraining-only data without chat transcripts did not increase asymmetry. A toy model with varying co-activation probabilities yielded symmetric exclusive features, so differing co-activation is a plausible partial explanation.
- Evidence: 2 models
  - models: smaller Claude 3 Sonnet-like base model; helpful-only fine-tuned model
- Expected (not as expected): The near-equal numbers of exclusive features in the two models were an a-priori unexpected observation.
  - "we discuss a few a-priori unexpected observations from applying this technique to real models, including the polysemanticity of model-exclusive features and the quantitative and qualitative symmetry"
- NOT FOUND IN THE TEXT: model "helpful-only fine-tuned model"

## Circuit Tracing: Revealing Computational Graphs in Language Models
tc-2025-circuit-tracing-methods

**c2107** Can per-prompt causal graphs of a transformer's computation be built from interpretable sparse features by replacing its MLPs with cross-layer transcoders, then pruned and checked with perturbations?
Answer (method): Yes. Cross-layer transcoders, frozen attention patterns and error nodes give linear feature-to-feature attribution graphs, with pruning and an interface. Case studies on an 18-layer model and Claude 3.5 Haiku give hypotheses that perturbations mostly support.
- Evidence: 2 models
  - models: 18L; Claude 3.5 Haiku

**c2108** Do cross-layer transcoders outperform per-layer transcoders and thresholded MLP neurons on reconstruction, sparsity, feature interpretability and attribution-graph metrics in language models?
Answer (direct): Cross-layer transcoders beat per-layer transcoders on the paper's main metrics, and both beat thresholded neurons. Graphs were shorter and more complete. At matched compute the advantage was mixed, with worse contrastive scores for the cross-layer transcoder.
- Evidence: 2 models, 1 dataset
  - models: 18L; Claude 3.5 Haiku
  - datasets: Pile (minus books)

**c2109** How faithfully do mechanisms in transcoder-based attribution graphs and their local replacement models match the effects of perturbations in the underlying language model?
Answer (partial): Graph influence predicts ablation effects (feature-to-feature Spearman about 0.72), and perturbation effects match about one layer downstream (cosine about 0.8). Discrepancies compound over layers, badly for perturbation magnitude, so faithfulness is only coarse.
- Evidence: 1 model, 1 dataset
  - models: 18L
  - datasets: Pile (minus books)

**c2110** What mechanism do language models use to add two-digit numbers, as seen through cross-layer transcoder features in Claude 3.5 Haiku and an 18-layer model?
Answer (direct): Features implement parallel heuristics: operand-specific, lookup-table and sum features, with varying precision and modularity. Lookup-table features join the inputs to the sums, forming a connected graph of heuristics. Interventions largely confirm the separable ones-digit and magnitude pathways.
- Evidence: 2 models, 1 dataset
  - models: Claude 3.5 Haiku; 18L
  - datasets: calc: a+b= prompts for a, b in [0, 99]
- NOT FOUND IN THE TEXT: dataset "calc: a+b= prompts for a, b in [0, 99]"

**c2111** Can context-independent feature-to-feature weights from cross-layer transcoders be made interpretable by filtering interference, for example with co-activation statistics?
Answer (partial): Many large raw virtual weights reflect interference between features that never co-activate. Weighting by activation statistics makes more connections interpretable, though it relies heavily on those statistics and handles inhibition poorly. Restricting to addition-active features gave a mostly interpretable global graph.
- Evidence: 2 models, 2 datasets
  - models: 18L; Claude 3.5 Haiku
  - datasets: calc: a+b= prompts for a, b in [0, 99]; CLT training data
- NOT FOUND IN THE TEXT: dataset "calc: a+b= prompts for a, b in [0, 99]"; dataset "CLT training data"

**c2112** Do attribution graphs computed with frozen attention patterns explain behaviors where attention computation is the crux, such as induction and multiple-choice answering?
Answer (null): No. In induction and multiple-choice examples the graphs only show direct token-to-output links and skip how attention chose them. Intervention on correct-answer features gave only a partial, conjectural account.
- Evidence: 1 model
  - models: Claude 3.5 Haiku

## From Black Box to Biomarker: Sparse Autoencoders for Interpreting Speech Models of Parkinson's Disease
arxiv-2507.16836

**c470** Do sparse autoencoder dictionary entries on a speech-based Parkinson's disease detector correlate with known acoustic features of Parkinsonian speech, such as spectral flux and spectral flatness?
Answer (direct): Yes. In a Whisper Small detector, the strongest correlated entries tracked spectral flux, spectral flatness and harmonic-to-noise ratio. Sex, age and pause measures showed no strong correlations, though distributed encoding of these cannot be fully ruled out.
- Evidence: 1 model, 1 dataset
  - models: Whisper Small
  - datasets: Quebec Parkinson Network (QPN)

**c471** Can sparse autoencoders be trained on small biomedical speech datasets using a mask-based activation, a single pooled dictionary vector per sample and a small dictionary while keeping high fidelity?
Answer (method): Yes, in one Whisper Small system: a mask-based activation with a 64-entry dictionary reconstructed activations closely, with under 2% absolute F1 drop, and beat ReLU on sparsity-fidelity trade-off across four sparsity weights.
- Evidence: 1 model, 1 dataset, 4 runs
  - models: Whisper Small
  - datasets: Quebec Parkinson Network (QPN)
  - runs: "computed over four values of λ = 0.03, 0.01, 0.003, 0.001 and four trials."
- NOT FOUND IN THE TEXT: the words for the number of runs

**c472** Is a speech feature linked to a sparse autoencoder entry in a Parkinson's detector associated with basal ganglia volumes measured by MRI in people with Parkinson's disease and controls?
Answer (direct): Spectral flux and the corresponding dictionary entry's activation correlated significantly with putamen volume, but not with caudate, pallidum or accumbens volumes. Based on participant-averaged scores from MRI taken near the time of recording.
- Evidence: 1 model, 1 dataset
  - models: Whisper Small
  - datasets: Quebec Parkinson Network (QPN)

## Deep Dreams Are Made of This: Visualizing Monosemantic Features in Diffusion Models
arxiv-2605.08218

**c1140** Can feature visualization by optimization be extended to latent diffusion models to give human-interpretable images of individual internal features?
Answer (method): Yes, qualitatively, in Stable Diffusion 1.5 fine-tuned on a style dataset (one layer, 30 features). It needs time step selection, optimization in the latent space, prior initialization via steering, and tuned regularization. Pixel-space regularizers transferred but needed different settings per variant.
- Evidence: 1 model, 1 dataset, 5 runs
  - models: Stable Diffusion 1.5
  - datasets: UnlearnCanvas Style50
  - runs: "Each feature is generated with 5 fixed seeds for the prior"

**c1141** Does disentangling a layer with sparse autoencoders make optimized feature visualizations more interpretable than optimizing raw layer channels in a latent diffusion model?
Answer (direct): Qualitatively, yes, for the features examined. Raw channel visualizations were polysemantic or noisy, while several SAE features gave clear, seed-consistent visualizations (e.g., diagonal composition, human figures) that matched their dataset examples. No quantitative metric was used.
- Evidence: 1 model, 1 dataset, 5 runs
  - models: Stable Diffusion 1.5
  - datasets: UnlearnCanvas Style50
  - runs: "Each feature is generated with 5 fixed seeds for the prior"

**c1142** Do optimized feature visualizations reveal information about diffusion model features that dataset examples and steering do not?
Answer (partial): In the case studies, yes. Dataset examples for one feature varied too widely to reveal its diagonal-composition meaning, and steering gave uninformative uniform images. Evidence is qualitative and from a few features.
- Evidence: 1 model, 1 dataset, 5 runs
  - models: Stable Diffusion 1.5
  - datasets: UnlearnCanvas Style50
  - runs: "Each feature is generated with 5 fixed seeds for the prior"

## Interpretability Transfer from Language to Vision via Sparse Autoencoders
arxiv-2605.24946

**c1281** Can a text-trained sparse autoencoder of a frozen LLM be reused to interpret visual tokens in a LLaVA-style model by adding an SAE reconstruction loss to the projector training?
Answer (direct): Yes. Adding the text-SAE reconstruction loss to projector training gave immediate low reconstruction error and sparsity, and roughly tripled the LLM-verified matching rate on average (e.g. DINOv2 with Gemma-2-2B). It also reached high matching rates on LLaMA-3.1-8B and held on 500 out-of-distribution images. Benchmark performance varied by backbone and encoder.
- Evidence: 3 models, 7 datasets
  - models: Gemma-2-2B-it; Gemma-2-9B-it; LLaMA-3.1-8B-Instruct
  - datasets: Conceptual Captions; LLaVA-1.5; DomainNet; MME; GQA; POPE; LLaVA-Bench

**c1282** Do visual tokens in vision-language models naturally align with a text SAE's sparse feature space only in deeper layers, and does this delayed alignment hold across LLM architectures?
Answer (dispute): Without SAE constraints, Gemma models replicate delayed alignment, with visual tokens aligning only in late layers. LLaMA-3.1-8B never converges and keeps a low matching rate throughout, so delayed alignment is not universal across architectures.
- Evidence: 3 models, 2 datasets
  - models: Gemma-2-2B-it; Gemma-2-9B-it; LLaMA-3.1-8B-Instruct
  - datasets: Conceptual Captions; LLaVA-1.5

**c1283** How well do different vision encoders (CLIP, I-JEPA, DINOv2) preserve patch-level spatial localization of concepts read out through a language SAE in a vision-language model?
Answer (direct): On Gemma-2-2B, DINOv2 localized concepts most accurately, followed by I-JEPA and then CLIP, which was far lower. DINOv2 significantly outperformed CLIP across the other LLM backbones, while CLIP's accuracy improved with larger LLMs.
- Evidence: 3 models, 1 dataset
  - models: Gemma-2-2B-it; Gemma-2-9B-it; LLaMA-3.1-8B-Instruct
  - datasets: COCO

**c1284** Does steering localized visual tokens with text-SAE concept directions enable object removal and replacement in vision-language models better than vision-only SAE steering baselines?
Answer (direct): On 100 COCO images with Gemma-2-2B, steering with the DINOv2-based aligned model scored higher than the best vision-only baselines, by about 35% on removal and 47% on replacement. Steering failed without the SAE constraint and was unreliable with CLIP or I-JEPA.
- Evidence: 1 model, 1 dataset
  - models: Gemma-2-2B-it
  - datasets: COCO

## Cross-Modal Latent Influence: Patch-Level Training Sample Attribution for Vision-Language Models
arxiv-2610.14190

**c1839** Can a training example's influence on a vision-language model prediction be decomposed through a shared sparse image–text latent space and localized to text phrases and image regions?
Answer (method): Yes. Combining a shared sparse autoencoder with EK-FAC influence estimation yields a chain from prediction to training example to latent to phrase or image region. Case studies on captioning and visual question answering (VQA) illustrate it, including a correct versus an incorrect prediction.
- Evidence: 2 models, 2 datasets
  - models: Qwen3-VL-2B-Instruct; Gemma-4-E2B-it
  - datasets: VizWiz-Captions; GQA

**c1840** Does adding region-based structured sparsity and phrase–region alignment to a shared image–text sparse autoencoder give more localized, cross-modally aligned features without degrading task performance?
Answer (direct): Yes. Visual footprint drops (e.g., 0.688 to 0.120 on GQA with Qwen), and modality balance generally improves, though dead latents rise on CheXpert with Qwen. Task performance changes only marginally after sparse autoencoder insertion. Structured sparsity and alignment contribute complementary gains.
- Evidence: 2 models, 3 datasets
  - models: Qwen3-VL-2B-Instruct; Gemma-4-E2B-it
  - datasets: VizWiz-Captions; CheXpert; GQA

**c1841** Are sparse autoencoder latents ranked by training-data influence more necessary and sufficient for a vision-language model's predictions than latents ranked by activation magnitude, firing frequency or at random?
Answer (direct): Yes, generally. Removing influence-ranked latents changes predictions far more (on GQA with Gemma at 256 latents, 38.3% flips versus 8.3% for activation ranking). Keeping only 64 influence-ranked latents recovers the original answer more often, with similar trends on VizWiz and CheXpert.
- Evidence: 2 models, 3 datasets
  - models: Qwen3-VL-2B-Instruct; Gemma-4-E2B-it
  - datasets: VizWiz-Captions; CheXpert; GQA

**c1842** Does removing the image input change which training examples are most influential for a vision-language model's prediction more than it changes the latent features carrying that influence?
Answer (direct): Yes. Training-example influence rankings become negatively correlated with and reorganized relative to the full-input rankings (Spearman -0.797 to -0.564). Absolute latent influence stays moderately to strongly positively correlated (0.543 to 0.795) across six model–dataset settings.
- Evidence: 2 models, 3 datasets
  - models: Qwen3-VL-2B-Instruct; Gemma-4-E2B-it
  - datasets: VizWiz-Captions; CheXpert; GQA

## ELROND: Exploring and decomposing intrinsic capabilities of diffusion models
arxiv-2602.10216

**c916** Can the local structure of the family of image distributions a text-to-image diffusion model produces be recovered by backpropagating differences between samples of a fixed prompt, and then decomposed with PCA or sparse autoencoders?
Answer (method): On a synthetic shape dataset with known ground truth, recovered subspaces had recall above 90% and mostly high precision (circle under 90%). On SDXL, directions found this way changed images far more than random directions of equal norm.
- Evidence: 1 model, 1 dataset
  - models: SDXL
  - datasets: synthetic shape dataset
- NOT FOUND IN THE TEXT: dataset "synthetic shape dataset"

**c917** Do directions recovered from the diffusion model's own gradients expose a wider range of concept-relevant variation than directions derived from external CLIP image embeddings, in SDXL-DMD?
Answer (direct): Steering SDXL-DMD with the recovered directions gave higher diversity than the base model and SliderSpace, with similar CLIP consistency. A VLM check found the variation concept-relevant, and a 40-person study preferred it for diversity and creativity, with fidelity statistically equivalent to the unperturbed model.
- Evidence: 1 model
  - models: SDXL-DMD

**c918** Can adding recovered conditioning directions mitigate mode collapse in distilled text-to-image diffusion models without retraining, as measured by FID against the teacher model?
Answer (direct): Steering SDXL-DMD with sparse autoencoder directions lowered FID versus the teacher more than the base distilled model or an external-embedding baseline did. Directions transferred from the teacher SDXL performed best, and sparse autoencoders beat PCA.
- Evidence: 2 models
  - models: SDXL-DMD; SDXL

## Causal Interpretation of Sparse Autoencoder Features in Vision
arxiv-2509.00749

**c524** Do input-attribution-based effective receptive fields recover or suppress SAE feature activations in CLIP ViT-L/14 better than ranking patches by activation magnitude?
Answer (direct): In insertion tests across layers, patches ranked by attribution recovered feature activation faster than activation-ranked patches, with Attention-LRP the best of the attribution methods compared. Local features also gained modestly.
- Evidence: 1 model, 1 dataset
  - models: CLIP-ViT-L/14
  - datasets: ImageNet-1K

**c525** How often are SAE features in CLIP ViT-L/14 non-local (top-activating patches inconsistent with the causal region), and how does this vary across layers?
Answer (direct): In manual review of the first 100 features per layer, non-local features were rare in early layers (only class-token features before layer 9) and rose to about 14% at layer 22, often for abstract compositional concepts.
- Evidence: 1 model, 1 dataset
  - models: CLIP-ViT-L/14
  - datasets: ImageNet-1K

## Reconstruct What Matters: Representation Cleaning for Sparse Autoencoders
arxiv-2612.35258

**c2235** Does removing downstream-irrelevant directions from the reconstruction target improve the sparsity versus output-fidelity trade-off of top-k sparse autoencoders on ImageNet vision models?
Answer (direct): Projecting onto a low-dimensional downstream-sensitive subspace shifts the sparsity–accuracy Pareto front toward higher fidelity across ResNet-50 layers and DINOv2 ViT-L/14, most strongly at high sparsity. Feature coherence is generally comparable or higher.
- Evidence: 2 models, 1 dataset
  - models: ResNet-50; DINOv2 ViT-L/14
  - datasets: ImageNet

**c2236** Does weighting samples by the fraction of activation norm retained after subspace cleaning make sparse autoencoders learn more task-relevant concepts in a dog-breed classifier?
Answer (direct): In a 50-breed ResNet-50 dog classifier probed with dog, unrelated and logo images, cleaning raised the share of dog-related features, and reweighting with a higher emphasis exponent raised it further. Retained-norm fraction was generally larger for dog images.
- Evidence: 1 model, 1 dataset
  - models: ResNet-50
  - datasets: ImageNet

**c2237** Does end-to-end training of sparse autoencoders on downstream output reconstruction give less faithful reconstructions of the inspected layer than cleaning-based training in a dog classifier?
Answer (replication): End-to-end SAEs fit training outputs but had near-zero or negative layer reconstruction R2 and lower validation accuracy than the cleaning-based SAE, suggesting overfitting and poor layer faithfulness. This confirms a limitation noted by Braun et al.
- Evidence: 1 model, 1 dataset
  - models: ResNet-50
  - datasets: ImageNet

**c2238** Can downstream-relevance-focused sparse autoencoders discover the single class-discriminating part in FunnyBirds, with a compact dictionary and extreme sparsity?
Answer (direct): Focused SAEs found a feature for the discriminating part in 103 of 120 class-pair SAEs, versus 0 of 120 for standard SAEs, even at extreme sparsity and small dictionaries. Sensitivity was computed from the two class logits' difference.
- Evidence: 1 model, 1 dataset
  - models: DINOv2
  - datasets: FunnyBirds

**c2239** Does training sparse autoencoders on cleaned, reweighted visual representations improve targeted concept removal in LLaVA-OneVision image captioning?
Answer (direct): Deleting 128 features gave 84.3% target deletion and 66.3% non-target retention for the focused SAE, versus 83.1% and 61.5% for the standard SAE. This is a single configuration on a COCO subset, scored by an LLM judge.
- Evidence: 1 model, 2 datasets
  - models: LLaVA-OneVision
  - datasets: ImageNet; COCO

## Are Sparse Autoencoder Benchmarks Reliable?
arxiv-2605.18229

**c1232** Can SAEBench quality metrics reliably distinguish SAE variants, given reseed noise on a fixed SAE and variance across training seeds and checkpoints, on Gemma-2-2b layer 12?
Answer (direct): Reseed noise varies by nearly two orders of magnitude across metrics. On similar Matryoshka SAEs only 7 of 34 metrics carry clear between-variant signal; the rest are dominated by seed noise. The sae-probes variant of sparse probing is most reliable.
- Evidence: 1 model, 1 dataset
  - models: Gemma-2-2b
  - datasets: SAEBench

**c1233** Do sparse probing, targeted probe perturbation and spurious correlation removal scores track ground-truth SAE quality on synthetic SAEs, and rise as SAEs train?
Answer (direct): Sparse probing correlates reasonably with ground truth but saturates; TPP is essentially uncorrelated at canonical settings. SCR ranks a perfect oracle below 11 of 35 SAEs, and SCR and TPP decline during training, mainly at large top-N.
- Evidence: 1 dataset
  - datasets: SynthSAEBench-16k

## Complete or Sparse: A Tale of Two Identifiabilities
arxiv-2610.20851

**c1871** When does supervised cross-entropy training recover latent variables up to a linear transformation, and how does the number of representation dimensions relative to the effective latent dimension matter?
Answer (theoretical): With at least as many dimensions as the rank of the true label-latent map, every optimal encoder is linear in the latents (up to directions the readout ignores). With fewer dimensions, the optimum is generically nonlinear, supported by simulations showing a transition at the capacity threshold.
- Evidence: 10 runs
  - runs: "Each configuration is evaluated over ten random seeds, and we report the final KL(p*∥q) as a function of m"
- Expected (as expected): In the undercomplete regime, the theory predicts the global optimum of the cross-entropy loss is generically nonlinear, with a transition at the capacity threshold.
  - "in which Theorem 4.2 predicts that the global optimum of the cross-entropy loss is generically nonlinear."
- NOT FOUND IN THE TEXT: the words for the number of runs

**c1872** Do non-negative activations plus an energy constraint make each neuron encode a single latent variable when latents are sparse and exponentially distributed given the label, at exact capacity?
Answer (theoretical): Proved that, among optimal encoders, those minimizing activation energy are scaled permutations of the latents, so each neuron encodes one latent, offering an account of grandmother cells. Simulations show axis alignment emerges only slowly, with a sparse non-negative latent model and ReLU output.
- Evidence: 10 runs
  - runs: "Each experiment is repeated with ten random seeds."
- Expected (as expected): At full capacity, every neuron should align with a single latent dimension when activations are constrained to be non-negative.
  - "in which our theory predicts that every neuron should align with a single latent dimension when activations are constrained to be non-negative."

**c1873** Can individual sparse latents be recovered from a learned encoder's activations by sparse dictionary learning, when labels depend on latents through a measurement matrix satisfying the spark condition?
Answer (theoretical): Proved that the learned encoder has the same null space as the true measurement matrix, so sparse latents are uniquely recoverable by sparse decoding. Simulations show near-perfect supervised Lasso recovery. Unsupervised dictionary learning is good only at high sparsity, and dense linear decoding recovers only a fraction of the latent variance.
- Evidence: 10 runs
  - runs: "Each experiment is repeated with ten random seeds."
- Expected (as expected): The learned encoder will recover the null space of A*, enabling full recovery of the sparse latent z from the compressed encoding via sparse decoding.
  - "the learned encoder will precisely recover the null space of A* , i.e. N(A) = N(A*) ; and this structural match enables full recovery of the high-dimensional sparse latent z"
- NOT FOUND IN THE TEXT: the words for what was expected

**c1874** Are neurons with more selective, monosemantic responses more likely to have a matching counterpart in other vision models, language models, or macaque inferotemporal cortex?
Answer (partial): A positive correlation between per-neuron monosemanticity and cross-system matching held for all vision-model pairs and more weakly for language models. In macaque inferotemporal cortex the correlations were positive but not statistically significant.
- Evidence: 7 models, 3 datasets
  - models: VGG-19; ResNet-50; ViT-b/16; DINOv2 ViT-S/14; GPT-2; Pythia-70m; TinyLlama
  - datasets: ImageNet; Wikipedia unigrams; macaque IT cortex recordings (Chabo and Tito, 3,200 images)
- Expected (partly): Well-disentangled (high-MIS) units in one system should have a counterpart in another, giving a positive MIS–MMU correlation.
  - "Our prediction is then simply a positive MIS–MMU correlation."
- NOT FOUND IN THE TEXT: dataset "macaque IT cortex recordings (Chabo and Tito, 3,200 images)"

## Revisiting End-To-End Sparse Autoencoder Training: A Short Finetune Is All You Need
arxiv-2503.17272

**c167** Can a short KL divergence plus MSE fine-tuning at the end of MSE-based SAE training match full end-to-end SAE training on cross-entropy loss increase at lower compute?
Answer (direct): Fine-tuning on the final 25M tokens reduced the cross-entropy loss gap by 20–50% and matched or exceeded full end-to-end training at most sparsity levels (Gemma-2-2B, Pythia-160M), at about half the wall-clock time. It was worse at the highest sparsity tested (K=20).
- Evidence: 2 models
  - models: Gemma-2-2B; Pythia-160M

**c168** Are the cross-entropy gains from KL fine-tuning, LoRA adapters and linear adapters on MSE-trained SAEs additive, or do they reflect a shared correctable error?
Answer (direct): Each method alone reduced cross-entropy loss, but combining them gave minimal extra gain, suggesting a shared, easily correctable error. Post-SAE linear or MLP adapters captured about 60% of the fine-tuning gain, and KL fine-tuning slightly beat full-model LoRA adapters for TopK SAEs.
- Evidence: 1 model
  - models: Gemma-2-2B

**c169** Can hyperparameters and sparsity penalties be transferred from MSE-only SAE training to a KL+MSE phase by dynamically scaling the KL term to the MSE loss?
Answer (method): Rescaling the KL term each batch by the ratio of MSE to KL loss removed the need to tune a separate balancing hyperparameter, with no observed degradation in final loss. A simple dynamic sparsity penalty adjustment kept L0 consistent for ReLU SAEs.
- Evidence: nothing stated

**c170** Does KL+MSE fine-tuning of pretrained SAEs improve supervised downstream interpretability metrics on SAEBench for ReLU and TopK SAEs?
Answer (partial): Results were mixed and depended on architecture and metric. ReLU SAEs improved notably on sparse probing and RAVEL but declined on spurious correlation removal; TopK SAEs changed less consistently. End-to-end SAEs scored lower on several metrics despite similar cross-entropy.
- Evidence: 1 model, 1 dataset
  - models: Gemma-2-2B
  - datasets: SAEBench

## AxBench: Steering LLMs? Even Simple Baselines Outperform Sparse Autoencoders
arxiv-2501.17148

**c38** How do sparse autoencoders and other representation-based steering methods compare with prompting and finetuning at steering long-form outputs of Gemma-2 2B and 9B models toward open-vocabulary concepts?
Answer (direct): Prompting performed best, followed by finetuning; among representation methods only rank-1 representation finetuning was competitive, and difference-in-means beat SAEs. SAEs and most supervised vector methods lagged far behind. Better SAE feature selection did not improve steering.
- Evidence: 2 models, 2 datasets
  - models: Gemma-2-2B; Gemma-2-9B
  - datasets: Concept500; Alpaca-Eval

**c39** Which methods best detect open-vocabulary concepts in Gemma-2 2B and 9B representations, and are SAEs competitive with supervised linear methods?
Answer (direct): Difference-in-means, linear probes and rank-1 representation finetuning performed best by AUROC with no significant differences, ahead of prompting. SAEs were significantly outperformed by five supervised methods on balanced data, and still performed poorly under class imbalance.
- Evidence: 2 models, 1 dataset
  - models: Gemma-2-2B; Gemma-2-9B
  - datasets: Concept500

**c40** Can a weakly supervised rank-1 representation method trained jointly on a detection and a steering objective be competitive for both concept detection and steering in Gemma-2 models?
Answer (method): The jointly trained method matched the best detection methods and was the only representation-based method competitive with prompting and finetuning in steering, with Pareto-optimal concept-versus-instruction tradeoffs. It lagged prompting on the larger 9B model.
- Evidence: 2 models, 2 datasets
  - models: Gemma-2-2B; Gemma-2-9B
  - datasets: Concept500; Alpaca-Eval

**c41** Can a benchmark built from LLM-generated synthetic data evaluate concept detection and steering methods at SAE scale for arbitrary natural-language concept descriptions?
Answer (method): Generates synthetic training data and evaluation data (hard negatives only in evaluation) from concept descriptions at low cost; steering is scored by an LLM judge. Run on 500 concepts; datasets released for about 16,000 GemmaScope concepts, with dictionaries trained only for top methods.
- Evidence: 2 models, 3 datasets
  - models: Gemma-2-2B; Gemma-2-9B
  - datasets: Concept500; Concept16K; Alpaca-Eval

## Base Models Know How to Reason, Thinking Models Learn When
arxiv-2510.07364

**c652** Does a base model steered by category vectors, gated by a thinking model's classifier, recover more of the base-to-thinking accuracy gap for RL-trained than for SFT-distilled reasoning models?
Answer (direct): Yes. Across nine base/thinking pairs on math benchmarks, hybrids recovered roughly 76% of the gap for RL-trained models but about 11% for SFT-distilled ones. Mixed SFT+RL recovery resembled distilled models, and distilled recovery grew with base size. Training loss was also lower for RL pairs.
- Evidence: 16 models, 3 datasets, 3 runs
  - models: Qwen2.5-Math-1.5B; R1-Distill-1.5B; Llama-3.1-8B; R1-Distill-8B; Qwen2.5-14B; R1-Distill-14B; Qwen2.5-32B; R1-Distill-32B; Qwen2.5-0.5B; ORZ-0.5B; Qwen2.5-1.5B; ORZ-1.5B; Qwen2.5-7B; ORZ-7B; ORZ-32B; QwQ-32B
  - datasets: GSM8K; MATH500; Hendrycks-MATH
  - runs: "we train three independent sets of category vectors per model"
- Expected (partly): The authors hypothesized that thinking models learn a heuristic for when to deploy reasoning mechanisms rather than learning the mechanisms themselves.
  - "Our hypothesis is that thinking models may learn a sophisticated heuristic for when to deploy these mechanisms, rather than learning the mechanisms themselves."

**c653** Can small sparse autoencoders trained on sentence-level activations of reasoning traces yield interpretable, complete and independent taxonomies of reasoning behaviors that are stable across random seeds?
Answer (method): Yes. Small-dictionary sparse autoencoders gave taxonomies scored by language-model judges and checked against human labels. In one 7B-model test, five seed retrainings matched about 93% of features, suggesting the taxonomy reflects activation geometry more than seed randomness.
- Evidence: 1 model, 1 dataset, 5 runs
  - models: ORZ-7B
  - datasets: MMLU-Pro
  - runs: "we retrain it five times with different seeds"

**c654** Are the learned category vectors, the sparse autoencoder-based category selection and the position gating each necessary for a hybrid model to recover the base-to-thinking gap?
Answer (direct): Yes. On two RL pairs (1.5B and 32B), random categories, random vectors, magnitude-only steering and random positions all sharply reduced recovery from about 77%. Random vectors and magnitude-only steering fell to or below zero; random positions hurt the smaller model most.
- Evidence: 2 models, 2 datasets
  - models: ORZ-1.5B; ORZ-32B
  - datasets: MATH500; GSM8K

## Scaling Monosemanticity: Extracting Interpretable Features from Claude 3 Sonnet
arxiv-2605.29358

**c1305** Can sparse autoencoders trained on a production-scale language model's middle-layer residual stream extract interpretable, abstract features, and are these more interpretable than neurons?
Answer (direct): On Claude 3 Sonnet, autoencoders with up to 34 million features yielded features specific at high activation, often multilingual and multimodal, and often responsive to abstract and concrete references. On random samples, these features beat MLP neurons on interpretability and specificity.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1306** Do sparse autoencoder training loss and the compute-optimal numbers of features and training steps follow power laws in compute, and can these guide hyperparameter choice?
Answer (direct): Over the tested ranges, compute-optimal loss fell roughly as a power law in compute. Optimal features, training steps and learning rate also followed approximate power laws, and these were used to set the large runs; loss is only a proxy for interpretability.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1307** Does clamping individual sparse autoencoder feature activations in a large language model change its outputs in ways consistent with the features' interpretations?
Answer (direct): Clamping features to high or low values changed outputs in interpretation-consistent ways, such as the model identifying as the Golden Gate Bridge, hallucinating errors in correct code, or acting as if asked to add. Some effects were prompt-sensitive.
- Evidence: 1 model
  - models: Claude 3 Sonnet
- Expected (not as expected): The authors did not expect that clamping the code error feature negative would make the model rewrite the code without the bug.
  - "Surprisingly, if we add an extra “ >>> ” to the end of the prompt (indicating that a new line of code is being written) and clamp the feature to a large negative activation, the model rewrites the code without the bug!"

**c1308** Do sparse autoencoder features in Claude 3 Sonnet represent safety-relevant concepts such as unsafe code, bias, sycophancy, deception, power-seeking and dangerous content?
Answer (direct): Features were found for each of these concepts. Clamping them caused corresponding behaviors, such as writing backdoors, praising sycophantically, or revealing a 'forgotten' word. The paper does not show these features are useful for safety.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1309** How completely do sparse autoencoder dictionaries cover the concepts a language model represents, and how does a concept's training-data frequency relate to having a dedicated feature?
Answer (direct): Coverage rose with dictionary size but stayed incomplete; only about 60% of London boroughs had features in the 34M dictionary. Feature presence was closely tied to training-data frequency, with a threshold slightly below the inverse of the alive-feature count.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1310** Does cosine similarity between sparse autoencoder feature vectors reflect conceptual relatedness, and do features split or appear as dictionary size grows?
Answer (direct): Nearby feature directions generally covered related concepts, with clusters in the neighborhoods examined. Features in smaller dictionaries split into finer features in larger ones, and some concepts appeared only in larger dictionaries.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1311** Can attribution and ablation over sparse autoencoder features identify intermediate computation steps behind a language model's multi-step completions?
Answer (partial): On the examples shown, top-attributed features matched intermediate steps such as the Kobe Bryant, California and capital features, and attribution agreed better with ablation than activation did. The main example was cherry-picked; for some other prompts, features mostly reflected model input or output.
- Evidence: 1 model
  - models: Claude 3 Sonnet

**c1312** Are sparse autoencoder features more interpretable and more effective for steering than linear probe or contrastive directions built from a few examples?
Answer (partial): In a few case studies, difference-of-activations probe directions could not be interpreted from their activating examples, and mostly did not steer behavior as expected. In the few-shot regime they may be less interpretable and effective than features, but this is not rigorously established.
- Evidence: 1 model
  - models: Claude 3 Sonnet

## Unlocking the Address Book: Dissecting the Sparse Semantic Structure of LLM Key-Value Caches via Sparse Autoencoders
arxiv-2512.10547

**c772** Can KV caches in 6B–9B LLMs be reconstructed with only a few active Top-K sparse autoencoder latents per key/value vector while keeping perplexity and zero-shot accuracy comparable to the dense baseline?
Answer (direct): On Yi-6B, Yi-9B, Mistral-7B and Llama-2-7B, using 8 or 32 active latents at one layer per model gave perplexity and zero-shot accuracy close to the dense baseline, sometimes with slightly lower perplexity.
- Evidence: 4 models, 7 datasets
  - models: Yi-6B; Yi-9B; Mistral-7B; Llama-2-7B
  - datasets: wikitext-2; HellaSwag; ARC-Easy; ARC-Challenge; PIQA; OpenBookQA; CommonsenseQA
- NOT FOUND IN THE TEXT: dataset "ARC-Challenge"; dataset "OpenBookQA"; dataset "CommonsenseQA"

**c773** Do Key and Value vectors in LLM attention differ in how many sparse autoencoder latents are needed to reconstruct them, across layer depths?
Answer (direct): Keys saturate near eight latents, recovering over 80% of cosine fidelity. Deep-layer Values are denser: fidelity at eight latents was 0.658 versus 0.767 at sixteen in Yi-6B, while shallow Values behave like Keys.
- Evidence: 1 model, 1 dataset
  - models: Yi-6B
  - datasets: wikitext-2

**c774** Do Top-K sparse autoencoder features of attention keys and values in Yi-6B show layer-dependent semantic roles, such as lexical patterns, syntactic structure and context-specific meanings?
Answer (partial): In qualitative inspection of ten probe cases in Yi-6B, shallow keys seemed to track local n-gram patterns, middle keys had broadly active syntactic features, and deep keys used distinct features for 'bank' senses. Values reused features as content carriers.
- Evidence: 1 model, 1 dataset
  - models: Yi-6B
  - datasets: wikitext-2

## AlignSAE: Concept-Aligned Sparse Autoencoders
arxiv-2512.02004

**c746** Does post-training a sparse autoencoder with concept supervision bind ontology relations to dedicated latent slots and enable causal concept-swap interventions in GPT-2 on synthetic biography question answering?
Answer (direct): Yes. At a mid layer (layer 6), binding was one-to-one on test data and 0.91 on unseen templates. Injecting a slot's decoded direction swapped answers with about 85% success at moderate strength, versus 0.04 at layer 0; larger strengths degraded control.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: synthetic biography dataset of Allen-Zhu and Li (2024)

**c747** Does concept-supervised post-training reduce feature fragmentation and entanglement compared with a standard unsupervised sparse autoencoder on GPT-2 biography relations?
Answer (direct): Yes. The standard sparse autoencoder spread each concept over hundreds to thousands of features, with a mutual information gap of 0 for all 1-hop concepts. The aligned version concentrated each concept on about one feature.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: synthetic biography dataset of Allen-Zhu and Li (2024)

**c748** Which loss components and training stages of concept-aligned SAE post-training are necessary for binding and swap control in GPT-2 on biography QA?
Answer (direct): Removing the alignment loss dropped binding to chance and nearly eliminated swap success. Removing orthogonality or value losses broke swaps or required very large intervention strengths. Skipping unsupervised pre-training worsened loss and sparsity but left binding feasible.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: synthetic biography dataset of Allen-Zhu and Li (2024)

**c749** Do concept-aligned SAE slots support step-wise binding and causal swaps in two-hop compositional relational reasoning in GPT-2, compared with a standard SAE and a linear probe?
Answer (direct): Yes. Step-wise binding was perfectly diagonal at both hops across 20 relations. Swap success was higher than for a standard SAE (about 4x at strength near 50) and a supervised linear probe.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: two-hop compositional reasoning task (Du et al., 2025)

**c750** Does concept-slot binding emerge before generalization during grokking-like training in a GPT-2 model on two-hop reasoning?
Answer (direct): Binding accuracy saturated early while validation accuracy jumped later. Binding went from diffuse (38% early) to perfectly diagonal after the transition, consistent with grokking as a shift from entangled to compositional representations.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: two-hop compositional reasoning task (Du et al., 2025)
- Expected (as expected): Before grokking, concept evidence is entangled across slots; after the transition, it becomes cleanly bound, with binding leading validation accuracy.
  - "Our hypothesis is that before grokking , concept evidence is present but not cleanly separated: the intended concept is encoded as a partially entangled mixture over slots."

## How much neuroscience does a neuroscientist need to know?
arxiv-2601.02063

**c1951** Do a few biological constraints, such as nonnegative firing and energy or space budgets, in task-trained neural networks suffice to constrain learned algorithms and predict single-neuron tuning in the brain?
Answer (theoretical): By synthesising prior work, the paper argues that nonnegativity and energy constraints break scale, rotation and permutation symmetries, yielding brain-like single-neuron tuning. It acknowledges the thesis is far from substantiated and is clearest for hippocampus and prefrontal cortex, not vision.
- Evidence: nothing stated

**c1952** Can single-neuron tuning in a trained one-hidden-layer ReLU network reveal which algorithm it learned on a twisted XOR task, and does an energetic cost account for the choice?
Answer (theoretical): In the twisted XOR task, a small separation of the classes along the extra dimension gives four-neuron solutions and a large one gives two-neuron solutions, readable from single neurons. An appendix shows energetic costs of the solutions explain this choice.
- Evidence: 1 model, 1 dataset
  - models: one-hidden-layer ReLU network
  - datasets: twisted XOR

## A Symmetry-Matching Approach to Blind-Spot Reduction in Sparse Autoencoders
arxiv-2610.24908

**c1901** Does adding a differentiable Gini-based perturbation-imbalance penalty to sparse autoencoder training lift weak perturbation responses and reduce response imbalance in GPT-2, Gemma 2 and Qwen 2.5?
Answer (direct): Yes, in these tests. Across three seeds and all three models, lower-tail relative and absolute code responses rose in every family and Gini imbalance fell, with no material general-text reconstruction cost. The relative lower-tail effect stayed positive under template and family resampling.
- Evidence: 3 models, 1 dataset, 3 runs
  - models: GPT-2; Gemma 2; Qwen 2.5
  - datasets: OpenWebText
  - runs: "Values are mean ± standard deviation across three seeds."
- NOT FOUND IN THE TEXT: the words for the number of runs

**c1902** Do standard L1, JumpReLU and minimum description length sparse autoencoder objectives reduce perturbation-response imbalance in GPT-2, Gemma 2 and Qwen 2.5?
Answer (null): No. Across three seeds, JumpReLU and MDL stayed close to the standard SAE: relative lower-tail response and Gini imbalance moved by under 0.001, unlike the Gini-regularised SAE.
- Evidence: 3 models, 3 runs
  - models: GPT-2; Gemma 2; Qwen 2.5
  - runs: "we trained JumpReLU and MDL across three seeds and compared them with the Standard and V -regularised checkpoints"
- NOT FOUND IN THE TEXT: the words for the number of runs

**c1903** Does the representation-level lift from Gini-regularised sparse autoencoders transfer to downstream probes, null-calibrated separation, clinical radiology minimal pairs and unseen perturbation families?
Answer (partial): Partly. Lower-tail lift appeared on radiology pairs and held-out family kinds. Null-calibrated separation was positive under fixed-family intervals for Gemma 2 and Qwen 2.5, but GPT-2 was uncertain. Probability-margin transfer was task-specific, with a cost on Gemma 2 laterality and a drop at ceiling on Qwen negation.
- Evidence: 3 models, 1 dataset
  - models: GPT-2; Gemma 2; Qwen 2.5
  - datasets: OpenI

**c1904** Can a single sparse autoencoder feature basis jointly equalize response profiles across many perturbation families, including unseen medical-domain families, without lowering sensitivity?
Answer (direct): Yes, in these tests. Joint regularisation on six and then sixteen families brought mean imbalance near zero on GPT-2 and Qwen 2.5, medical families included, and mean sensitivity mostly rose rather than being suppressed.
- Evidence: 2 models
  - models: GPT-2; Qwen 2.5

**c1905** Can representational blind spots in sparse autoencoder codes be formally defined and measured with a hierarchy of perturbation-response quantities derived from symmetry matching?
Answer (theoretical): The paper defines a hierarchy from exact sampled zero-response sets through margin sets and lower-tail magnitudes to Gini imbalance, and shows Gini is scale-invariant. It therefore needs lower-tail measures alongside it.
- Evidence: nothing stated

## Decomposing The Dark Matter of Sparse Autoencoders
arxiv-2410.14670

**c125** How much of the sparse autoencoder reconstruction error vector and its norm can be linearly predicted from the original activation, in Gemma 2 and Llama 3.1 language models?
Answer (direct): A large share is linearly predictable: about 70–95% of the variance in error norm and roughly 15–72% of the error vector, depending on SAE width, sparsity, layer and model. Wider, denser SAEs have less predictable error vectors.
- Evidence: 3 models, 1 dataset
  - models: Gemma 2 2B; Gemma 2 9B; Llama 3.1 8B
  - datasets: the Pile

**c126** Can the per-token reconstruction error norm of a larger sparse autoencoder be predicted from that of a smaller one on Gemma 2 9B layer 20?
Answer (direct): Yes. A scalar multiple of a smaller SAE's per-token error norm predicts a larger SAE's error norm with high R², though accuracy falls as the SAEs' widths grow further apart. Larger SAEs mostly struggle on the same contexts as smaller ones.
- Evidence: 1 model, 1 dataset
  - models: Gemma 2 9B
  - datasets: the Pile

**c127** Does the part of SAE error that is not linearly predictable from the activation differ qualitatively from the linearly predictable part, in terms of norm predictability, learnability and downstream loss?
Answer (direct): In one Gemma 9B layer 20 SAE, nonlinear error gave an SAE about 5 points higher unexplained variance and less interpretable latents. Both error components raised cross-entropy loss roughly in proportion to their size, for the most part.
- Evidence: 1 model, 1 dataset
  - models: Gemma 2 9B
  - datasets: the Pile

**c128** Can inference-time gradient pursuit, or linear prediction from earlier-layer SAE outputs, reduce nonlinear SAE error in Gemma 2 9B layer 20?
Answer (partial): Gradient pursuit lowers total unexplained variance by 3–5% but leaves nonlinear error almost unchanged. Earlier-component SAE outputs explain about 4–14% of nonlinear error but only about 6–10% of total SAE error.
- Evidence: 1 model, 1 dataset
  - models: Gemma 2 9B
  - datasets: the Pile

## Activation Differences Reveal Backdoors: A Comparison of SAE Architectures
arxiv-2605.07324

**c1155** Do sparse autoencoders trained on base-versus-fine-tuned activation differences isolate a year-triggered SQL injection backdoor better than L1-trained crosscoders in a small fine-tuned language model?
Answer (partial): Yes, in most conditions. Differential SAEs reached a score of about 0.40, with precision 1.0 and zero false positive rate at layer 18, while crosscoders scored near zero, except 0.235 at layer 26 in full-rank.
- Evidence: 1 model, 1 dataset
  - models: SmolLM2-360M
  - datasets: SQL injection backdoor dataset (procedurally generated, year-triggered)
- Expected (not as expected): The authors hypothesized that Crosscoders' joint representation would better capture fine-tuning changes; Diff-SAE instead outperformed them.
  - "Our results decisively contradict the hypothesis that Crosscoders’ joint representation would better capture fine-tuning changes."
- NOT FOUND IN THE TEXT: dataset "SQL injection backdoor dataset (procedurally generated, year-triggered)"

**c1156** Can the quality of a single sparse-autoencoder feature at isolating backdoor-triggered activations be quantified with a metric combining precision, recall and false positive rate?
Answer (method): The paper defines a score as the F1 of precision and recall times one minus false positive rate, with bootstrap confidence intervals, and applies it to rank features. It notes the 95th-percentile threshold and 20% trigger prevalence mechanically shape the values.
- Evidence: 1 model, 1 dataset
  - models: SmolLM2-360M
  - datasets: SQL injection backdoor dataset (procedurally generated, year-triggered)
- NOT FOUND IN THE TEXT: dataset "SQL injection backdoor dataset (procedurally generated, year-triggered)"

**c1157** Do backdoors in fine-tuned language models manifest as directional activation shifts rather than sparse feature activations?
Answer (theoretical): The paper offers this as one explanation for why difference-based autoencoders outperform joint ones. The evidence is indirect and consistent with, not a test of, the hypothesis.
- Evidence: 1 model, 1 dataset
  - models: SmolLM2-360M
  - datasets: SQL injection backdoor dataset (procedurally generated, year-triggered)
- NOT FOUND IN THE TEXT: dataset "SQL injection backdoor dataset (procedurally generated, year-triggered)"

## Unveiling Decision-Making in LLMs for Text Classification : Extraction of influential and interpretable concepts with Sparse Autoencoders
arxiv-2506.23951

**c450** Does a sparse autoencoder trained jointly with a classifier head and an activation-rate sparsity loss extract more interpretable and causally influential concepts for LLM text classifiers than ICA, ConceptSHAP, HI-Concept and TopK-SAE?
Answer (direct): Across seven backbone LLMs and four classification datasets, it gave the highest interpretability and sparsest activation rates and the second-best causality, behind HI-Concept. Recovery accuracy stayed acceptable, revealing a causality–interpretability trade-off. Ablations show the classifier raises causality and the sparsity loss raises interpretability.
- Evidence: 7 models, 4 datasets
  - models: BERT; DeBERTa-v3; Pythia(410M); Pythia(1B); GPT-J; Mistral-Instruct; Llama-Instruct
  - datasets: AG News; IMDB; TweetEval offensive language identification; TweetEval sentiment analysis
- NOT FOUND IN THE TEXT: dataset "TweetEval offensive language identification"; dataset "TweetEval sentiment analysis"

**c451** Can the interpretability of sentence-level concepts be measured without human raters or LLM judges, using cosine similarity of external sentence-encoder embeddings of concept-activating sentences?
Answer (method): Two metrics were proposed, based on pairwise cosine similarity of sentence-encoder embeddings of concept-activating sentences, and they distinguished the methods tested. Sentence similarity was expected to rise with shared concepts, and was higher for ClassifSAE than for baselines.
- Evidence: 2 models, 4 datasets
  - models: GPT-J; Pythia-1B
  - datasets: AG News; IMDB; TweetEval offensive language identification; TweetEval sentiment analysis
- Expected (as expected): Sentence similarity was expected to increase with the number of shared top-activating concepts k.
  - "We expect SentenceSim(k) to increase with k, since a higher k implies greater overlap in top-p concepts."
- NOT FOUND IN THE TEXT: dataset "TweetEval offensive language identification"; dataset "TweetEval sentiment analysis"; the words for what was expected

**c452** Does training a joint-classifier sparse autoencoder on cached hidden states take less time than HI-Concept and ConceptSHAP when extracting concepts from LLM classifiers?
Answer (direct): On AG News, it needed up to 83% less training time than HI-Concept and 69% less than ConceptSHAP for the largest model tested (Llama 3.1 8B Instruct), because it does not load downstream LLM layers during training.
- Evidence: 7 models, 1 dataset
  - models: BERT; DeBERTa-v3; Pythia(410M); Pythia(1B); GPT-J; Mistral-Instruct; Llama-Instruct
  - datasets: AG News

## VLMProbe: An Open-source Library for VLM Probing and Interpretation
arxiv-2610.33072

**c1925** Can lens readouts, attention attribution, causal interventions and sparse autoencoder analysis run through one common model interface across vision-language, language and vision models?
Answer (method): The open-source library does this with shared model adapters, calibration and checkpoint utilities, evaluation pipelines and visualizations. It was demonstrated on five pretrained vision-language models, plus GPT-2, ViT and several vision encoders, though some tools are not yet available on all five.
- Evidence: 7 models, 5 datasets
  - models: SmolVLM-500M-Instruct; InternVL3-1B-hf; Qwen3-VL-2B-Instruct; Pixtral-12B; LLaVA-1.5-7B; GPT-2; ViT-B/16
  - datasets: GQA; MMVP; VSR; VisOnlyQA; COCO

**c1926** Do different lens methods (logit, tuned, Jacobian, attention-head, embedding-neighbor, Patchscope) give consistent readouts of the same model decision?
Answer (partial): Not consistently. On one GPT-2 IOI prompt, three residual lenses first select the target at layer 9 but differ earlier, and heads vary within a layer. In one LLaVA case, Patchscope failed to verbalize shirt color, and embedding neighbors were mixed.
- Evidence: 2 models, 2 datasets
  - models: GPT-2 small; LLaVA-1.5-7B
  - datasets: IOI; GQA

**c1927** Do local attribution estimates and attention heatmaps agree with measured effects of removing or replacing the same inputs or activations?
Answer (partial): Not reliably. First-order patching estimates missed large replacement effects (even reversing sign), attention maps that looked plausible disagreed with deletion curves, and the higher-cost EAP-IG ranking did not beat EAP in one circuit test. Evidence comes from a few single-input cases.
- Evidence: 4 models, 2 datasets
  - models: SmolVLM-500M-Instruct; LLaVA-1.5-7B; ViT-B/16; GPT-2
  - datasets: GQA; IOI

**c1928** Which information routes and attention heads carry visual evidence to the answer in vision-language models, as tested by attention knockout and controlled path patching?
Answer (partial): In LLaVA-1.5-7B on one input, blocking image-to-question attention at layers 8–16 hurt the answer more than blocking image-to-prediction attention. Path patching found influential sender heads in five models, but without a full circuit or size-matched controls.
- Evidence: 5 models, 2 datasets
  - models: LLaVA-1.5-7B; SmolVLM-500M-Instruct; InternVL3-1B-hf; Qwen3-VL-2B-Instruct; Pixtral-12B
  - datasets: GQA; MMVP

**c1929** How does the strength of residual visual steering change the grounding and fluency of image descriptions in vision-language models?
Answer (partial): Effects depend on both model and strength. Steering added some supported visual details but also unsupported claims, and at high strength object-token logits moved favorably while free generation became repetitive. The test used one image and three models, without the full original method.
- Evidence: 3 models, 1 dataset
  - models: LLaVA-1.5-7B; SmolVLM-500M-Instruct; Qwen3-VL-2B-Instruct
  - datasets: COCO

**c1930** Do reconstruction fidelity, concept readout and spatial localization agree when ranking pretrained sparse autoencoders from different recipes?
Answer (direct): Not necessarily. Reconstruction advantages did not establish concept-readout or localization advantages in the paper's tests. Some dictionaries had poor reconstruction yet beat shuffled controls, and visual coverage ranged from 36% to 100%.
- Evidence: 9 models, 3 datasets
  - models: Pythia-160M; CLIP B/32; DINO B/16; CLIP L/14-336; CLIP B/16; SigLIP B/16; DINOv2 B/14; Qwen2.5-VL-3B; Qwen3-VL-4B
  - datasets: Pile; AG News; COCO2017

## Identifying Sparsely Active Circuits Through Local Loss Landscape Decomposition
arxiv-2504.00194

**c182** Can decomposing the gradient of the loss between paired outputs recover known sparsely active subnetworks in toy neural networks, including ones with superposed features, superposed circuits and higher-rank circuits?
Answer (method): Yes. The method nearly recovered the intended subnetworks in all four toy models, and subnetworks derived from the circuit-superposition model correlated strongly with the true coefficients. Reconstruction error ranged from 6% to 32%, and extra subnetworks helped avoid poor local minima.
- Evidence: 4 models
  - models: TMS; TMCS; Higher Rank Circuit Superposition toy model; X ↦ X^2 toy model
- Expected (as expected): The authors expected the X ↦ X^2 model to have 5 subnetworks, one per input feature.
  - "We a priori expected the model to have 5 subnetworks, one for each input feature."
- NOT FOUND IN THE TEXT: model "Higher Rank Circuit Superposition toy model"; model "X ↦ X^2 toy model"

**c183** Does moving a toy model's parameters along one learned subnetwork direction change predictions mainly for the samples that rely on that subnetwork, including in a nonlinear model?
Answer (partial): Largely yes. In both toy models, perturbing one subnetwork mainly changed outputs for relevant samples. In the nonlinear model, very large perturbations began affecting other samples, though the relevant-to-irrelevant ratio stayed high.
- Evidence: 2 models
  - models: TMS; X ↦ X^2 toy model
- Expected (as expected): The authors hoped that intervening on a subnetwork would strongly affect relevant samples and barely affect others.
  - "we hope that intervening on a subnetwork has a strong effect on the predictions of relevant samples, and little effect on others."
- NOT FOUND IN THE TEXT: model "X ↦ X^2 toy model"

**c184** Can decomposing gradients of the loss in parameter space yield human-interpretable subnetworks in real pretrained models, such as a small transformer language model's attention block and a small convolutional image classifier?
Answer (partial): Preliminary qualitative results suggest many subnetworks are interpretable in the language model (word pairs, grammar, subjects), with 40% reconstruction error. In the image model they were less obviously interpretable, with 23% reconstruction error and about 40% dead subnetworks.
- Evidence: 2 models
  - models: tiny-stories-8M; mobilenet-v3-small

## Evaluating and Designing Sparse Autoencoders by Approximating Quasi-Orthogonality
arxiv-2503.24277

**c178** Can an activation function that matches the feature-activation norm to the input embedding norm train sparse autoencoders without a fixed k and match or beat top-k and batch top-k reconstruction on GPT-2?
Answer (method): On GPT-2 layers 6, 7 and 8, the norm-matching activation function with a norm-matching loss gave lower reconstruction error than top-k and batch top-k, beating the earlier scaling-law boundary. This depends on tuning the loss coefficient.
- Evidence: 1 model, 1 dataset
  - models: GPT-2
  - datasets: OpenWebText

**c179** Can the squared L2 norm of a sparse feature vector be bounded in closed form from the dense embedding norm and the quasi-orthogonality of a linear dictionary?
Answer (theoretical): Yes. Assuming the linear representation hypothesis, the squared feature norm lies within a closed-form interval around the squared embedding norm, set by the dictionary's quasi-orthogonality and the number of features. This is shown by proof.
- Evidence: nothing stated

**c180** Can sparse autoencoder feature activations be evaluated by comparing them to the input embedding, and does this give different assessments than normalized reconstruction error?
Answer (method): A lower-bound estimate of dictionary quasi-orthogonality and a plot of embedding norm versus feature norm assess input-feature alignment. On GPT-2 Small and Gemma Scope, this metric differs from normalized MSE in distribution shape, modality and ranking of layers.
- Evidence: 2 models, 1 dataset
  - models: GPT-2 Small; Gemma Scope
  - datasets: OpenWebText

**c181** Do decoders of pretrained sparse autoencoders satisfy the quasi-orthogonality level permitted by the Johnson-Lindenstrauss lemma?
Answer (partial): No. Pretrained SAE decoders often exceed the Johnson-Lindenstrauss-derived upper bound on quasi-orthogonality, so even state-of-the-art SAEs do not reach the theoretically permitted level.
- Evidence: 2 models
  - models: GPT-2 Small; Gemma Scope

## Signal in the Noise: Polysemantic Interference Transfers and Predicts Cross-Model Influence
arxiv-2505.11611

**c307** Do interference patterns found in two small language models transfer to larger instruction-tuned black-box models, so that token-gradient steering and prompt injection predictably shift next-token outputs?
Answer (partial): Shared interference from two small models raised target tokens into the top-10 predictions of larger models, reaching over 95% success for some types with tuned gradient steering. Transfer was significant for some types and weak for others.
- Evidence: 5 models
  - models: Pythia-70M; GPT-2-Small; Llama-3.1-8B-Instruct; Llama-3.1-70B-Instruct; Gemma-2-9B-Instruct

**c308** Can steering with sparse autoencoder features, token gradients, or prepended text that are semantically unrelated to a target feature but interfere with it shift GPT-2-Small and Pythia-70M outputs toward the target?
Answer (direct): Yes: all three methods shifted predictions toward the target, more strongly at higher interference, even controlling for semantic similarity. Token-gradient steering was about ten times stronger than feature-direction steering; prompt injection was weaker on cosine similarity but not on weighted overlap.
- Evidence: 2 models
  - models: GPT-2-Small; Pythia-70M
- Expected (as expected): If two feature directions interfere in activation space despite being nearly orthogonal semantically, enhancing one will influence the other, allowing covert steering.
  - "Our hypothesis posits that if two feature directions interfere in $\mathcal{A}_{\ell}$, despite being nearly orthogonal in $\mathcal{M}$, then enhancing one will inevitably influence the other to some degree."
- NOT FOUND IN THE TEXT: the words for what was expected

**c309** Are shared, semantically unrelated interfering feature pairs across two small language models explained by higher-order semantic relations that LLM annotators can identify?
Answer (partial): Only 27.7% of annotated pairs were judged by at least one LLM to have a plausible higher-order link. High-interference pairs were chosen as more related 64.3% of the time in a paired test, a modest effect, so most structure stays opaque.
- Evidence: 2 models
  - models: Pythia-70M; GPT-2-Small

**c310** Are neurons that encode more SAE features more vulnerable to masking or amplification in Pythia-70M and GPT-2-Small, as measured by output shift?
Answer (direct): More polysemantic neurons shifted outputs more. For super-neurons connected to over 500 features, amplification strongly altered outputs while masking had less effect than for less polysemantic neurons.
- Evidence: 2 models
  - models: Pythia-70M; GPT-2-Small
