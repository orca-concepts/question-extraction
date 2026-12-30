# Approaches trial

20 pages, each asked twice with the place model (claude-sonnet-5-5) and twice with the judge model (claude-opus-5-5).

| Measure | place | judge | hope |
|---|---|---|---|
| Answer-key answers that found rivals (both answers) | 6/17 (35%) | 8/18 (44%) | 80%+ |
| Answer-key pairs put in different approaches | 53/62 (85%), 0 left out | 63/69 (91%), 25 left out | 75%+ |
| Pages where both answers agree on rivals | 18/19 (95%) | 20/20 (100%) | 85%+ |
| Pairs both answers agree on (where both found rivals) | 199/231 (86%) | 764/783 (98%) | 80%+ |
| Failed pages | 1 | 0 |  |
| Average approaches per page | 3.0 | 4.2 |  |
| Share of children in an approach | 93% | 78% |  |
| Cost for a page | $0.0175 | $0.0336 |  |
| Estimated cost for all pages | $6.19 | $11.88 |  |

These targets are a first guess; a miss is a reason to look, not proof of a mistake.

## o8 (has an answer key)
What optimization target, if not sparsity, best yields interpretable decompositions without failures such as feature splitting, absorption and composition?

### place (claude-sonnet-5-5)
  first answer failed: the description of "Information-theoretic or probabilistic objectives" is longer than 160 characters; the description of "Masking and structured-sparsity variants" is longer than 160 characters
  second answer stored but not the first

### judge (claude-opus-5-5)
  Choice: Which training objective to use for interpretable decompositions (approaches)
  • a5 Supervised or anchored training signals: Use concept labels, ontologies, token embeddings, task routes or cross-modal alignment in the loss to tie latents to intended concepts.
      - o616: How can supervision from concept labels, annotations or ontologies in the training objective make dictionary latents align with intended concepts and resist splitting?
      - o182: Can supervised concept tokens in sparse autoencoders be extended to abstract, textural or globally distributed concepts for which spatial segmentation masks are hard to obtain?
      - o238: Can concept dictionaries for supervised sparse auto-encoders be built automatically with large vision-language models at the scale of thousands of attributes?
      - c1483: Can a sparse autoencoder be trained on Transformer residual streams with a vocabulary-anchoring loss so that most decoder features lie close to token embeddings, giving each feature a nearest-token name?
      - c1677: Does fine-tuning a sparse autoencoder with a failure-prediction objective make its latent directions more class-specific without harming reconstruction or decoder orthogonality, in CLIP-B/16 on ImageNet-1K validation?
      - c1824: Can a TopK sparse autoencoder on a frozen self-supervised speech encoder be organised into linguistic and paralinguistic routes with factor-specific retention and suppression, as measured by independent probes?
      - c1827: Do cross-factor adversarial objectives contribute to suppressing speaker and phone information in the opposing routes of a routed sparse autoencoder on SPEAR features?
      - c2072: Can a sparse autoencoder be trained with palette-paired plots, using agreement and swapped reconstruction, to split visual token features into separate content and style banks?
      - c898: Does an alignment penalty enforcing equal average activation energy across modalities improve sparse autoencoder recovery of shared atoms on synthetic data with known ground truth, without hallucinating them?
      - o278: Would a lexical-identity penalty during sparse autoencoder training yield features that are monosemantic at the sense level?
  • a3 Nested and hierarchical objectives: Train dictionaries with nested or hierarchical losses across sizes or levels, such as Matryoshka, meta-SAEs or group lasso, to capture several granularities.
      - o615: How can nested or hierarchical training objectives be designed so that dictionaries capture features at several granularities without splitting, hedging or absorbing them?
      - o21: Can approaches such as meta-SAEs, attribution dictionary learning, group lasso or hierarchical sparse coding solve or mitigate feature absorption in sparse autoencoders?
  • a7 Masking and modified sparsity mechanisms: Keep sparsity but change its mechanism: masked-token training, structured group sparsity, quadratic latents, new selection rules or activation functions.
      - c1061: Does masked-token training change sparse autoencoder performance on reconstruction and downstream interpretability benchmarks (sparse probing, targeted probe perturbation, spurious correlation removal)?
      - c1062: How does the masking probability used in training affect absorption and reconstruction in sparse autoencoders?
      - c1172: Are receptive fields of squared-projection (quadratic) latents exponentially smaller in high dimension than those of linear thresholded latents on the uniform sphere?
      - o26: Can an activation function that favors directions with large higher-order derivatives be implemented efficiently to handle locally flat, noise-robust regions of activation space?
      - o619: How do changes to the sparsity-enforcing mechanism (selection rule, penalty form or encoder score) affect interpretability, dead latents and probing performance?
      - o378: Are the training objectives of explicit L0-penalized sparse coding and TopK SAEs equivalent?
  • a6 Non-sparsity information objectives: Replace the sparsity penalty with probabilistic, entropy, InfoMax, binary, dense, monosemanticity-score or description-fidelity objectives.
      - o618: Which objectives that do not rely on a sparsity penalty (probabilistic, information-theoretic, binary or unmixing-based) can extract interpretable features from network activations?
      - c827: How do optimizer choice (SGD versus Adam) and learning rate affect final loss and feature quality when training an encoder with a log-sum-exp plus InfoMax objective on MNIST?
      - c946: Does adding a monosemanticity-score-based training loss to sparse autoencoders on frozen vision encoder features increase latent monosemanticity and class purity, and what does it cost in reconstruction quality?
      - c2059: Can a method that learns natural-language descriptions of specific behaviors from data yield descriptions that match their activation directions better than PCA, SAEs and expert taxonomies?
      - c2062: Which components of training soft prompts into behavior descriptions (prompt residualization, fidelity objective, language regularizer, cycle consistency) matter, and does optimizing beat selecting from LLM-generated candidates?
      - o185: Do sparse coders mixing binary and continuous features, with the mixture set in a data-dependent way, reduce unexplained variance and high-frequency features?
      - o148: Can feature-extraction methods be designed that find features that are not necessarily sparse, such as SAEs allocating capacity to dense subspaces?
      - o322: Do dense, partially negative subunit activations limit the interpretability of lossless linear disentanglement compared with sparse non-negative codes?
  • a4 Decorrelation and orthogonality penalties: Add penalties that decorrelate latents or reduce overlap between decoder directions to cut redundancy and absorption.
      - o1110: How can penalties that decorrelate latents or reduce overlap between feature directions improve the interpretability of decompositions and reduce redundancy and absorption?
      - o357: Does cross-sample consistency regularization suppress legitimate polysemanticity when distinct features have moderately aligned decoder directions?
  • a8 Temporal and contextual constraints: Use the temporal and contextual structure of activations across token positions as a constraint or inductive bias for the decomposition.
      - o495: How can the temporal and contextual structure of activations be used as a constraint or inductive bias for decomposing them into interpretable latents?
  • a1 Causal and gradient-aware objectives: Train latents using causal effects, downstream gradients, controllability or interaction terms, so they reflect features the network actually uses.
      - o1108: How can training objectives that use causal effects or gradients, rather than activation sparsity alone, make dictionary latents reflect features the network actually uses?
      - o190: Can SAE training objectives that directly optimize controllability under sparsity yield utility-calibrated features without heavy post-hoc feature selection?
      - o199: Can sparsity penalties be designed that align interacting latents to represent composite concepts rather than single-latent alignment?
      - o265: Would combining weight regularization with end-to-end sparse dictionary learning objectives improve feature quality?
  • a2 Changing the reconstruction target or geometry: Change what the dictionary reconstructs, such as MLP input-output maps, or the loss and coordinates it is trained in, such as whitening.
      - o1109: How does changing what a dictionary is trained to reconstruct, or the geometry and loss it is trained in, affect the interpretability and recovery of its latents?
  shared:
      - o492: How do correlated, hierarchical or nested features lead sparsity-based decompositions to split, absorb or hedge features, and how does this change with dictionary width and sparsity level?
      - o493: What theoretical analysis can show when a reconstruction-plus-regularizer objective recovers true features and when it favors splitting, absorption or collapse?
      - o494: How does the loss landscape of a feature-decomposition objective, including its local minima, determine which features training actually finds?
      - o614: Why is sparsity an inadequate proxy for interpretability, and how do its failures show up in real sparse decompositions and in tests of their latents' causal effects?
      - o645: How can the interpretability of learned latents, and failure modes such as feature splitting, absorption and hedging, be measured reliably across dictionary widths, sparsity levels, layers and architectures?
      - o165: How should the sparsity level (L0) of a sparse dictionary be chosen so that its latents recover the network's true features rather than mixtures of them?
      - o57: Does feature splitting and suboptimal training objectives explain why sparse autoencoders fail to learn fully general features for complex concepts such as answerability?
  other:
      - o52: Can sparse autoencoder architectures or training objectives be designed to avoid the frequency bias between discourse topics and linguistic patterns, rather than correcting it only at the explanation stage?
      - o121: Is the improved autointerpretability of structured dictionaries due to better sparse encoding or to better dictionaries themselves?
  second answer found 8 approach(es) vs 8

## o15
Is the superposition hypothesis fundamentally valid, and how do networks compute natively on features in superposition?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary sides of the goal (empirical validity, capacity bounds, native computation, measurement, recovery, scaling, downstream effects), so none is a rival route to a shared end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions cover different necessary parts of the topic: empirical validity, capacity limits, native computation, measurement, recovery methods, scaling and downstream effects. Answering one still leaves the others needed.
  second answer also found no rivals

## o540 (has an answer key)
How can features be grouped into coherent modules or clusters using similarity or interaction measures that reflect how the network uses them?

### place (claude-sonnet-5-5)
  Choice: Which similarity or interaction measure to use for grouping features into modules (approaches)
  • a1 Decoder-vector similarity: Group features by how close their decoder (dictionary) directions are, or how their decoder latents correlate, then inspect what each group shares.
      - c608: Do protein sparse autoencoder features with similar dictionary vectors form clusters sharing biological function with distinct specializations?
      - o88: Can interpretability methods that find multidimensional features, such as clustering sparse autoencoder features or extracting mutually sparse sets of dense latents, recover component features better than standard sparse autoencoders?
      - o166: Can correlations between the decoder latents of a sparse autoencoder reveal the correlational structure between underlying model features?
  • a2 Usage-based feature measures: Group features by a measure tied to how the model uses them, such as an optimal-transport semantic distance or a pairwise interaction metric.
      - c1299: Can feature circuits from SAEs be automatically compressed into interpretable supernodes by clustering features with an optimal-transport semantic distance?
      - c1380: Does clustering crosscoder features by their pairwise interaction metric produce semantically meaningful feature clusters in a small language model?
  other:
      - o1032: Does allowing overlapping communities, so a neuron can belong to several groups, improve discovery of neuron groups in language models?
  second answer disagreed on whether there are rivals (rivals then none)

### judge (claude-opus-5-5)
  No rivals: The studies all cluster features and differ mainly in the similarity measure used (dictionary vectors, semantic distance, interaction), which are settings of one method; others cover separate concerns like overlap or multidimensional recovery.
  second answer also found no rivals

## o567 (has an answer key)
How can finetuning, pruning or merging of existing pretrained models make their weights sparser or more modular, so that behaviors concentrate in compact, separable components?

### place (claude-sonnet-5-5)
  No rivals: Each child covers a different side of making models sparser or more modular (low-rank finetuning, merging separately finetuned models, post-training pruning, circuit condensation), and none is a competing route to one shared end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each question covers a different aspect of the aim: compact low-rank finetuning updates, merging separately finetuned models, and pruning, applied once to vision transformers and once to language-model circuits, so no single shared choice divides them.
  second answer also found no rivals

## o480 (has an answer key)
How do sparse dictionary methods carry over to multimodal and vision-language models, giving latents that reconstruct activations and support circuit analysis, steering and interpretation?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary sides of carrying sparse dictionaries to vision-language models (reuse of text SAEs, multimodal training, interpretation, circuits, steering), and the SAE-versus-transcoder comparisons are single evaluations rather than competing routes to one shared end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  Choice: Where the dictionary for vision-language activations comes from (approaches)
  • a1 Reuse a text-trained sparse autoencoder: Apply a sparse autoencoder trained on the language model's text activations to visual tokens, sometimes training the projector so visual tokens fit it.
      - c85: Can features from a sparse autoencoder trained on text be used to classify images when applied to activations of a vision-language model?
      - c1281: Can a text-trained sparse autoencoder of a frozen LLM be reused to interpret visual tokens in a LLaVA-style model by adding an SAE reconstruction loss to the projector training?
      - c1283: How well do different vision encoders (CLIP, I-JEPA, DINOv2) preserve patch-level spatial localization of concepts read out through a language SAE in a vision-language model?
      - c1284: Does steering localized visual tokens with text-SAE concept directions enable object removal and replacement in vision-language models better than vision-only SAE steering baselines?
      - c103: Can sparse autoencoders trained on multimodal data reconstruct multimodal LLM activations better than text-trained sparse autoencoders, and transfer to the base text-only LLM?
      - c969: Does training transcoders on multimodal data rather than text-only data reduce reconstruction error in a vision–language model's MLP layers, and how do dead latents vary with expansion factor and layer?
  • a3 Sparse autoencoder with cross-modal alignment: Add a cross-modal alignment constraint during sparse autoencoder training so text-side feature directions act on image tokens.
      - c1462: Does a sparse autoencoder with a cross-modal alignment constraint yield text-side feature directions that steer generation from image tokens in vision-language models, compared with unaligned sparse autoencoders and heuristic baselines?
      - c1465: Do sparse-autoencoder steering effects with cross-modal alignment transfer to other vision-language architectures, including a mixture-of-experts model?
      - c1463: How do additive steering and suppression with sparse-autoencoder features vary across layer depth in LLaVA-v1.6-Mistral-7B?
      - c1464: Does the best layer for linear probing of image-caption matching also give the best steering success in a vision-language model?
  • a2 Train dictionaries on multimodal activations: Train sparse autoencoders or transcoders directly on image and text token activations of the multimodal model.
      - c103: Can sparse autoencoders trained on multimodal data reconstruct multimodal LLM activations better than text-trained sparse autoencoders, and transfer to the base text-only LLM?
      - c969: Does training transcoders on multimodal data rather than text-only data reduce reconstruction error in a vision–language model's MLP layers, and how do dead latents vary with expansion factor and layer?
      - c388: Can sparse autoencoders trained jointly on image and text tokens of a vision-language model yield faithful, interpretable features, including for ImageNet class directions?
  other:
      - c670: Do sparse autoencoder features of a large multimodal model include many low-level visual perception features, unlike those found in language models?
      - c968: Can circuit tracing with per-layer transcoders and attribution graphs be applied to a vision–language model to produce interpretable, causally validated circuits for multimodal tasks?
      - c970: How do visual and semantic concepts get represented and integrated across layers of a vision–language model such as Gemma-3-4B-it?
      - c971: What internal circuit mechanisms underlie image-based arithmetic and the six-finger hallucination in a vision–language model?
      - c1023: Does zero-ablating task-selective SAE features at a mid-decoder layer change model predictions in a vision-language model, despite being a tiny fraction of the dictionary?
      - c1258: Do transcoder-based attributions identify image-patch-to-token pathways in a vision-language model more faithfully than sparse autoencoder attributions, as measured by patch ablation and image-region alignment?
      - c1842: Does removing the image input change which training examples are most influential for a vision-language model's prediction more than it changes the latent features carrying that influence?
      - o943: Does SAE steering success in vision-language models depend on where the SAE sits (vision encoder vs language-model layer), on a cross-modal alignment constraint, and on the success criterion used?
  other choice: Transcoders versus sparse autoencoders for tracing image-to-token pathways
  second answer found 3 approach(es) vs 3

## o471 (has an answer key)
How well do sparse dictionary methods transfer to image generation models, giving interpretable latents that can causally steer, edit or erase content in generated images?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary aspects of how sparse dictionary methods transfer to image generation (training feasibility, latent interpretability, steering, erasure, generalization), and most apply the same sparse-autoencoder method to different models or settings, so no single shared choice is contested.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions test different needed parts of how sparse dictionaries transfer to image generators: training feasibility, interpretability, steering, erasure and generalization. The method variants are mostly one technique applied across models, layers and settings, so they do not form one shared choice.
  second answer also found no rivals

## o318 (has an answer key)
How can attention superposition and weight-superposition interference be addressed for understanding circuits?

### place (claude-sonnet-5-5)
  No rivals: The children cover different sides of the goal: two address attention superposition through singular vectors (theory and empirical check of one method), and one addresses weight-superposition interference by parameter decomposition, so they are not competing routes to one end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The singular-vector studies address attention superposition and the parameter decomposition addresses weight-superposition interference; these are separate problems, so solving one still leaves the other needed.
  second answer also found no rivals

## o607 (has an answer key)
How can benchmarks measure whether sparse dictionary latents separate, detect and steer distinct concepts, including word senses and other known concepts?

### place (claude-sonnet-5-5)
  No rivals: Each child is a different benchmark or audit aimed at a different side of the goal (word-sense separation, concept detection and steering, recovery against probes, single-feature isolation), so none replaces another and all are still needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each question covers a different part of the benchmarking goal: separating word senses, detecting and steering described concepts, recovering probe-defined concepts, and isolating one behaviour, so none replaces another.
  second answer also found no rivals

## o456 (has an answer key)
How can the monosemanticity or interpretability of individual latents be scored directly, without relying on written explanations, and how well do such scores agree with human judgment?

### place (claude-sonnet-5-5)
  Choice: Which kind of direct score to use for the monosemanticity or interpretability of a latent, without written explanations (approaches)
  • a1 Activation-weighted similarity scores: Weight pairwise embedding similarity between a neuron's inputs by its activations, then check the score against human judges and extend or scale it.
      - c186: Can neuron-level monosemanticity of image-activated neurons be measured with an activation-weighted pairwise image-embedding similarity score that agrees with human judgments?
      - c185: Do sparse autoencoders trained on vision-language model activations yield more monosemantic neurons than the original model neurons, and how do width and sparsity affect this?
      - c842: Can the semanticity and multimodality of individual sparse autoencoder neurons be measured jointly with a cosine-similarity-weighted co-activation score across two modalities?
      - c1492: Can monosemanticity of sparse autoencoder neurons be measured in recommender embeddings by using embedding cosine similarity between items in place of image similarity?
      - c947: Can the monosemanticity score be computed exactly in time linear, rather than quadratic, in the number of images, and does a mini-batch version track the full-dataset score?
      - o252: Would ensembles of semantic models or more robust similarity estimates reduce the sensitivity of embedding-similarity-based monosemanticity scores to bias and model quality?
      - o75: Can a neuron-level monosemanticity metric based on activation-weighted similarity be adapted to text representations?
      - o63: Can contextualized similarity metrics yield interpretability scores that account for context-dependent human judgments?
  • a2 Embedding similarity or clustering of examples: Embed activating examples, tokens or descriptions with an external encoder and use their similarity or clustering as the measure.
      - c2250: Can the monosemanticity of a sparse autoencoder latent be measured without concept labels, using the similarity of context-aware text-encoder embeddings of its strongly activating tokens in LLM activations?
      - c451: Can the interpretability of sentence-level concepts be measured without human raters or LLM judges, using cosine similarity of external sentence-encoder embeddings of concept-activating sentences?
      - c465: Can a small sentence-embedding model score SAE latent interpretability cheaply by testing whether activating examples cluster apart from non-activating ones?
      - c423: Does the semantic similarity among a feature's multiple concept descriptions provide a polysemanticity measure that agrees with human judgments of polysemanticity?
      - c2050: Does a vision-foundation-model clustering measure of visual polysemanticity agree with human judgments better than an entropy score based on vision-language-model descriptions?
  • a4 Classifier-based and separability metrics: Train classifiers or compare concept-conditioned activation distributions to measure how cleanly a concept is isolated in a feature.
      - c437: Can the monosemanticity of latent features for a labeled concept be quantified with a classifier-based score covering feature capacity, local disentanglement and global disentanglement?
      - c1272: Can disentanglement be measured with classifier-based metrics on reconstructed images so that localist and distributed latent representations can be compared?
      - c498: Can the separability of a neuron's concept-conditioned activation distributions be measured with a Jensen–Shannon-distance-based score that predicts how precisely concepts can be erased?
      - o1035: Do decodability and isolation proxies for sparse autoencoder dictionaries on time-series models agree with human or automated descriptions of individual latents?
  • a5 Label-free structural indicators: Score monosemanticity from properties of the activations themselves, such as binarized coherence, unit stability or conformal efficiency.
      - c1546: Can monosemanticity of sparse autoencoder latents be measured without concept labels or external embedding encoders, using set-based coherence of binarized latent activations, in a way that agrees with established indicators?
      - c2011: Is the distinguishability (stability) of SAE-identified units positively associated with their monosemanticity across language and diffusion models and SAE architectures?
      - c2028: Can polysemanticity be measured without human-concept labels by the gain in conformal prediction efficiency when features are split, and does it occur in a model without superposition?
  • a3 LLM-based or task-based tests: Judge latents by having an LLM or a contrastive task run a test, such as spotting an intruder or telling story pairs apart.
      - c464: Can SAE latent interpretability be measured without natural language explanations, using LLM-based intruder detection, and do LLM scores agree with human scores?
      - c565: Can feature interpretation be evaluated by having an LLM find commonalities among top-activating tokens and judge held-out tokens, avoiding numerical activation simulation?
      - c522: Can the interpretability of sparse autoencoders be evaluated without an external LLM judge, using contrastive story pairs, in a way that agrees with SAEBench interpretability rankings?
  second answer found 4 approach(es) vs 5

### judge (claude-opus-5-5)
  Choice: How to score a latent's monosemanticity without written explanations (approaches)
  • a1 Embedding similarity of activating inputs: Embed a latent's activating images, items, tokens or sentences with a separate encoder and score how similar or clustered they are.
      - c186: Can neuron-level monosemanticity of image-activated neurons be measured with an activation-weighted pairwise image-embedding similarity score that agrees with human judgments?
      - c185: Do sparse autoencoders trained on vision-language model activations yield more monosemantic neurons than the original model neurons, and how do width and sparsity affect this?
      - o75: Can a neuron-level monosemanticity metric based on activation-weighted similarity be adapted to text representations?
      - c842: Can the semanticity and multimodality of individual sparse autoencoder neurons be measured jointly with a cosine-similarity-weighted co-activation score across two modalities?
      - c947: Can the monosemanticity score be computed exactly in time linear, rather than quadratic, in the number of images, and does a mini-batch version track the full-dataset score?
      - o252: Would ensembles of semantic models or more robust similarity estimates reduce the sensitivity of embedding-similarity-based monosemanticity scores to bias and model quality?
      - c1492: Can monosemanticity of sparse autoencoder neurons be measured in recommender embeddings by using embedding cosine similarity between items in place of image similarity?
      - c2250: Can the monosemanticity of a sparse autoencoder latent be measured without concept labels, using the similarity of context-aware text-encoder embeddings of its strongly activating tokens in LLM activations?
      - c451: Can the interpretability of sentence-level concepts be measured without human raters or LLM judges, using cosine similarity of external sentence-encoder embeddings of concept-activating sentences?
      - c465: Can a small sentence-embedding model score SAE latent interpretability cheaply by testing whether activating examples cluster apart from non-activating ones?
      - o63: Can contextualized similarity metrics yield interpretability scores that account for context-dependent human judgments?
      - c2050: Does a vision-foundation-model clustering measure of visual polysemanticity agree with human judgments better than an entropy score based on vision-language-model descriptions?
  • a3 Concept-labelled classifier metrics: Use labelled concepts and classifiers or distribution distances to measure how well a concept is captured and isolated in latents.
      - c437: Can the monosemanticity of latent features for a labeled concept be quantified with a classifier-based score covering feature capacity, local disentanglement and global disentanglement?
      - c1272: Can disentanglement be measured with classifier-based metrics on reconstructed images so that localist and distributed latent representations can be compared?
      - c498: Can the separability of a neuron's concept-conditioned activation distributions be measured with a Jensen–Shannon-distance-based score that predicts how precisely concepts can be erased?
      - o1035: Do decodability and isolation proxies for sparse autoencoder dictionaries on time-series models agree with human or automated descriptions of individual latents?
  • a4 Label-free activation-pattern indicators: Derive monosemanticity from the latents' own activations, such as binarized set coherence, stability or conformal efficiency gains.
      - c1546: Can monosemanticity of sparse autoencoder latents be measured without concept labels or external embedding encoders, using set-based coherence of binarized latent activations, in a way that agrees with established indicators?
      - c2011: Is the distinguishability (stability) of SAE-identified units positively associated with their monosemanticity across language and diffusion models and SAE architectures?
      - c2028: Can polysemanticity be measured without human-concept labels by the gain in conformal prediction efficiency when features are split, and does it occur in a model without superposition?
  • a5 Diversity of generated concept descriptions: Score polysemanticity from how varied the multiple model-generated descriptions of one latent are, via similarity or entropy.
      - c423: Does the semantic similarity among a feature's multiple concept descriptions provide a polysemanticity measure that agrees with human judgments of polysemanticity?
      - c2050: Does a vision-foundation-model clustering measure of visual polysemanticity agree with human judgments better than an entropy score based on vision-language-model descriptions?
  • a2 LLM judging of activating examples: Have a language model spot intruders or find commonalities among top-activating examples, then judge held-out ones.
      - c464: Can SAE latent interpretability be measured without natural language explanations, using LLM-based intruder detection, and do LLM scores agree with human scores?
      - c565: Can feature interpretation be evaluated by having an LLM find commonalities among top-activating tokens and judge held-out tokens, avoiding numerical activation simulation?
  other:
      - c522: Can the interpretability of sparse autoencoders be evaluated without an external LLM judge, using contrastive story pairs, in a way that agrees with SAEBench interpretability rankings?
  second answer found 6 approach(es) vs 5

## o629 (has an answer key)
How can sparse dictionary decomposition be run on frontier-scale language models using only limited hardware, while still yielding interpretable latents?

### place (claude-sonnet-5-5)
  Choice: How to cut the cost of building a sparse dictionary of language-model activations (approaches)
  • a2 Mixture-of-experts sparse autoencoders: Route each input among smaller expert sparse autoencoders so that training costs less and the dictionary can be larger.
      - o94: Can combining mixture-of-experts with sparse autoencoders reduce training cost and enable much larger autoencoders?
  • a1 Training-free sampled dictionaries: Build the dictionary directly from sampled activations or word-replacement directions, with little or no training, and decode with matching pursuit where used.
      - c331: Can a dictionary of sampled activations with matching pursuit decompose LLM residual-stream activations as well as sparse autoencoders, at a small fraction of the training cost?
      - c332: Can sparse dictionary decompositions that find interpretable, monosemantic features be trained on 70B and 405B parameter LLMs on a single consumer GPU?
      - c2095: Can a zero-training dictionary of word-replacement directions reconstruct hidden states and next-token predictions in GPT-2 Small, Gemma-2-2B and Llama-3.1-8B as well as or better than public sparse autoencoders?
  second answer found 2 approach(es) vs 2

### judge (claude-opus-5-5)
  Choice: How to make building a sparse dictionary cheap enough for limited hardware (approaches)
  • a1 Mixture-of-experts sparse autoencoders: Route inputs among smaller expert autoencoders to cut training compute and allow much larger dictionaries.
      - o94: Can combining mixture-of-experts with sparse autoencoders reduce training cost and enable much larger autoencoders?
  • a2 Sampled-activation dictionaries: Build the dictionary from sampled model activations and decode with matching pursuit, needing little training.
      - c331: Can a dictionary of sampled activations with matching pursuit decompose LLM residual-stream activations as well as sparse autoencoders, at a small fraction of the training cost?
      - c332: Can sparse dictionary decompositions that find interpretable, monosemantic features be trained on 70B and 405B parameter LLMs on a single consumer GPU?
  other:
      - c2095: Can a zero-training dictionary of word-replacement directions reconstruct hidden states and next-token predictions in GPT-2 Small, Gemma-2-2B and Llama-3.1-8B as well as or better than public sparse autoencoders?
  second answer found 2 approach(es) vs 2

## o84
How can interpretability decomposition and localization methods be compared fairly through standardized benchmarks, so we can tell which ones give real improvements?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary parts of fair comparison (shared benchmarks, threshold-free metrics, protocol choices, metric agreement, reliability checks, tooling, reproducibility, ranking stability) rather than competing routes to one shared choice.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each sub-question covers a different necessary part of fair comparison: shared benchmarks, threshold-free metrics, extraction protocols, metric agreement, reliability checks, reproducibility, tooling and ranking stability.
  second answer also found no rivals

## o516
Does lower reconstruction error in sparse dictionaries translate into more faithful circuit-level accounts of the model's computation?

### place (claude-sonnet-5-5)
  No rivals: The children test different sides of whether lower reconstruction error gives faithful circuits (completeness scores, ground-truth circuit correctness, error propagation, model adaptation, direct objectives), so they are complementary parts rather than competing routes to one end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions test the same link between reconstruction error and faithful circuits under different architectures, measures and settings, with two probing alternative objectives, so no single choice divides them into rival routes.
  second answer also found no rivals

## o1071
How does dictionary width change the extent of feature splitting and absorption, and does a larger dictionary remove these failures or make them worse?

### place (claude-sonnet-5-5)
  No rivals: Each child covers a different side of the width question (synthetic recovery, condition number, aggregate metrics, vision models, transcoders), so none is a different route to the same end and answering one still leaves the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each sub-question covers a different necessary part of how width affects splitting and absorption: synthetic recovery, links to feature conditioning, aggregate metrics, vision models and transcoders, so none competes with another.
  second answer also found no rivals

## o1093
How well do sparse dictionary latents support steering, data selection, retrieval and error detection in vision-language models compared with non-decomposition baselines?

### place (claude-sonnet-5-5)
  No rivals: Each child tests SAE latents for a different use (steering, data selection, retrieval and embedding editing, classification, diagnostics), so these are complementary parts, and the comparisons with baselines sit inside individual children rather than between them.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The questions cover different uses of sparse dictionary latents: steering, data filtering, retrieval editing, classification and diagnostics. Within steering, they test variants of one method across models, layers and concept types rather than competing routes.
  second answer also found no rivals

## o19
How can weight sparsity and modularity be induced during training or finetuning so that network mechanisms become separable?

### place (claude-sonnet-5-5)
  Choice: Which training stage or mechanism to use to make a network's weights sparse or modular so its mechanisms separate (approaches)
  • a2 Post-training finetuning, pruning, merging: Start from existing pretrained models and use low-rank finetuning, pruning or merging to concentrate behaviors into compact, separable components.
      - o567: How can finetuning, pruning or merging of existing pretrained models make their weights sparser or more modular, so that behaviors concentrate in compact, separable components?
      - o211: Do individual rank-1 LoRA adapter directions have a causal effect on model outputs when used for steering?
  • a1 Sparse weights from scratch: Train networks with most weights constrained to zero from the start, then study capability, circuit size and the cost of reaching verifiable circuits.
      - o566: How can weight sparsity be induced when training networks from scratch, and what does it do to capability, circuit size and the cost of reaching a given level of performance?
  • a3 Built-in modular structure: Build modularity into training through architecture, activation sparsity or objectives that penalize connectivity between groups of neurons.
      - o31: Can mixture-of-experts architectures with many cross-layer experts be designed to be intrinsically decomposable and interpretable?
      - c611: Do modular, heavy-tailed neuron-neuron graph structures emerge in the parameter matrices and attention state of trained language models with sparse positive activations?
      - o677: How can training objectives that directly penalize connectivity between groups of neurons, rather than the number of non-zero weights alone, produce separable modules that each implement a distinct mechanism?
  shared:
      - o632: How can we tell whether the components produced by sparsifying or modularizing a network, such as weights, neurons, adapters and circuits, correspond to distinct, interpretable mechanisms?
      - c1516: Do larger single-weight ablation effects make a weight more likely to have a verified short description in sparse and dense transformers?
  second answer found 3 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: Which route to use to make network weights sparse or modular (approaches)
  • a2 Post-training sparsifying of pretrained models: Finetune, prune, merge or adapt existing pretrained models so behaviors concentrate in compact, separable weight changes or circuits.
      - o567: How can finetuning, pruning or merging of existing pretrained models make their weights sparser or more modular, so that behaviors concentrate in compact, separable components?
      - o211: Do individual rank-1 LoRA adapter directions have a causal effect on model outputs when used for steering?
  • a1 Weight-sparse training from scratch: Train networks with most weights held at zero from the start, studying capability, circuit size and cost under a fixed non-zero budget.
      - o566: How can weight sparsity be induced when training networks from scratch, and what does it do to capability, circuit size and the cost of reaching a given level of performance?
  • a3 Built-in modular structure: Use architectures, connectivity penalties or sparse activations so that modular, separable structure arises in the weights.
      - o31: Can mixture-of-experts architectures with many cross-layer experts be designed to be intrinsically decomposable and interpretable?
      - o677: How can training objectives that directly penalize connectivity between groups of neurons, rather than the number of non-zero weights alone, produce separable modules that each implement a distinct mechanism?
      - c611: Do modular, heavy-tailed neuron-neuron graph structures emerge in the parameter matrices and attention state of trained language models with sparse positive activations?
  shared:
      - o632: How can we tell whether the components produced by sparsifying or modularizing a network, such as weights, neurons, adapters and circuits, correspond to distinct, interpretable mechanisms?
      - c1516: Do larger single-weight ablation effects make a weight more likely to have a verified short description in sparse and dense transformers?
  second answer found 3 approach(es) vs 3

## o466
How do dictionary design choices such as architecture, training objective, dictionary size and ensembling affect how useful latents are for downstream tasks?

### place (claude-sonnet-5-5)
  No rivals: The children study different design dimensions (dictionary size, architecture, training objective, ensembling) and how they combine, and these can be used together rather than chosen between, so each is a separate part of the goal.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The questions each study a different design setting — dictionary size, architecture, training objective, ensembling — that can be chosen independently and even combined, so they are complementary parts rather than routes to one choice.
  second answer also found no rivals

## o630
How vulnerable are the concepts represented by sparse dictionary latents, and the behavior controlled through them, to deliberately crafted perturbations of the input or of the activations?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary parts of the goal (input-perturbation attacks on SAE concepts, where the fragility lies, transfer across models, a robustness-measurement framework, clamping interventions, and design factors), so none is a different route to the same end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The questions cover different sides of the same vulnerability: input attacks on concept representations, where the fragility lies, transfer, measurement, activation attacks on clamped behavior, and dictionary design choices.
  second answer also found no rivals

## o1095
How reliable, unbiased and reproducible are automated interpretability scores produced by language or vision-language model pipelines?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary sides of judging automated interpretability scores (scoring methods, stability, confounds, judge bias, human agreement, cost), so none is a competing route to the same end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions cover different necessary sides of judging automated interpretability scores, namely building the scoring pipelines, their stability under pipeline changes, confounds in what they measure, judge bias, agreement with human experts and cost, so answering one still leaves the others needed.
  second answer also found no rivals

## o468
How well can latents from vision-language and vision models detect model errors and recover from them, compared with other failure-prediction baselines?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary parts of one goal (detecting failures against baselines, which concepts separate failures from correct predictions, and recovering through latent edits), and the same SAE-latent method is applied across models and datasets, so there is no single choice among competing routes.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions cover different necessary sides of one goal: detecting errors from latents, explaining which concepts mark failures, and recovering via latent edits.
  second answer also found no rivals

## o571
How can nonlinear components of a network, such as activations and normalization layers, be replaced or removed so that its computation becomes tractable to analyze?

### place (claude-sonnet-5-5)
  No rivals: The children cover different parts of the goal (replacing activations with tensor-network layers, removing LayerNorm from trained transformers, and measuring how much easier analysis becomes), so fully answering one still leaves the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The sub-questions cover different necessary parts: making activations analyzable, removing normalization layers, and measuring the analyzability gain. The two LayerNorm-removal studies apply one method to different models.
  second answer also found no rivals
