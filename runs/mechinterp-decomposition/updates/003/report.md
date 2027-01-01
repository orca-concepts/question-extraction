# Update 3

## Papers added (2)
- **Causal Abstraction: A Theoretical Foundation for Mechanistic Interpretability** (2023-01-01) — 4 question(s), under: How can existing mechanistic interpretability methods be compared within a single framework, in terms of what each method assumes and what kind of claim about a network it supports?; How can the faithfulness and complexity of a mechanistic explanation be given a precise formal definition, including the notions of explanation and abstraction on which those scores rest?; How can a mechanistic description of a neural network be empirically verified as a faithful account of the computation the model actually performs?
- **Sparse Autoencoders Reveal Temporally Stable Medical Semantics During Diffusion Recovery** (2026-12-25) — 3 question(s), under: Can techniques that capture connections between components and across denoising steps, such as circuits or crosscoders, help interpret larger multi-step diffusion models?; How can sparse dictionary learning capture representations that unfold across denoising timesteps and network blocks in diffusion models?; How do sparse dictionary methods carry over to medical and scientific imaging models, recovering domain concepts that experts recognise?

1 of these were late papers; they wait for a later `qx consolidate`.

## Goals created (20)
- How far can sparse autoencoders trained on text be reused to interpret visual inputs to vision-language models, and what determines how well their features apply to image activations and localize concepts in patches?
- What do the latents of sparse dictionaries represent in vision-language models, and how do visual and semantic content appear, merge and depend on the image input across layers?
- How can transcoders be used to trace circuits in vision-language models, and how faithful are the resulting attributions compared with those from sparse autoencoders?
- How well do features from sparse decompositions support sparse, few-shot and out-of-distribution probing compared with raw-activation linear probes and standard sparse autoencoders?
- How well do sparse dictionary latents recover domain-specific information, such as syntax, code roles, music, vision, video or financial regimes, compared with raw-activation or task-specific baselines?
- How does steering with sparse dictionary latents compare with prompting, finetuning and other representation-based baselines when all are evaluated on a shared steering benchmark?
- How can a fixed-k (top-k) selection rule for active latents be designed so that sparse dictionaries reconstruct better than penalty-based sparsity at the same number of active latents?
- How well can sparse dictionary latents steer the generated outputs of vision-language models, and what limits the precision and stability of that steering compared with simpler intervention baselines?
- How well can sparse dictionary latents support retrieval and editing in the joint embedding space of vision-language models, compared with non-decomposition baselines?
- How effectively can steering with sparse autoencoder features defend language models against jailbreak attacks across models and attack settings, without harming helpfulness?
- To what extent do sparse autoencoder features involved in handling harmful requests encode harmful intent or content, rather than surface cues such as position or wording?
- How can safety-relevant features or directions in language models be located and causally validated through suppression or steering?
- How well do interventions on sparse dictionary features, such as amplifying or ablating them, produce targeted, causally meaningful changes in the behavior of diffusion, recurrent and state-space sequence models?
- How does the architecture of a sparse dictionary, including its activation function and encoder-decoder structure, affect how useful its latents are for downstream tasks such as probing, concept removal and steering?
- How do training objective choices, such as added loss terms or constraints on the dictionary, affect how useful its latents are for downstream tasks?
- How can information-theoretic training objectives extract interpretable features from network activations while avoiding dense, dead or redundant latents?
- How can the function of individual experts in mixture-of-experts language models be labeled or decoded in natural language, and how can those labels be validated?
- How can the faithfulness and complexity of a mechanistic explanation be given a precise formal definition, including the notions of explanation and abstraction on which those scores rest?
- How can existing mechanistic interpretability methods be compared within a single framework, in terms of what each method assumes and what kind of claim about a network it supports?
- How can a mechanistic description of a neural network be empirically verified as a faithful account of the computation the model actually performs?

Raised questions added: 2

## Did not fit the graph
Held answers are kept out of the export, so they will not appear on the site.

### Answers held because no goal covers them (0)

### Raised questions not added (0)

### Answers added whose wording still points at their paper (0)

## New answers to older questions
- Raised questions that gained an answer: 0
- Disputes and replications linked to the work they name: 0
- Questions moved beneath a raised question: 0

## Reasons reworded for readers
- Worded this update: 20

## Keeping the new fields current
- Code: looked at 2 paper(s), 0 link(s) exported, 0 dead.
- What was measured: done.
- Approaches: examined 21, failed 0.

## Deferred and failed
- Deferred to a later update (over the limit): 0
- Failed this update (retried next time, given up after three): 0

## Cost by step
- screen: $0.0409
- extract: $0.3043
- verify: $0.0152
- place: $1.5307
- review: $1.2595
- split: $0.3666
- notes: $0.8394
- match: $0.0691
- measured: $0.0003
- reasons: $0.0458
- **total**: $4.4718 (limit $30)

## What to do next
Import `orca-import.json` into Orca through **Import** to publish this update.
