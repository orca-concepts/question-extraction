# Approaches trial

20 pages, each asked twice with the place model (claude-sonnet-5-5) and twice with the judge model (claude-opus-5-5).

| Measure | place | judge | hope |
|---|---|---|---|
| Answers that found rivals on "rivals" pages | 22/24 (92%) | 24/24 (100%) | 80%+ |
| Answers that found none on "none" pages | 13/14 (93%) | 10/14 (71%) | 85%+ |
| Answer-key answers that found rivals (both answers) | 19/26 (73%) | 22/26 (85%) |  |
| Answer-key pairs put in different approaches | 115/127 (91%), 14 left out | 111/117 (95%), 29 left out | 75%+ |
| Pages where both answers agree on rivals | 19/20 (95%) | 20/20 (100%) | 85%+ |
| Pairs both answers agree on (where both found rivals) | 691/696 (99%) | 835/857 (97%) | 80%+ |
| Failed pages | 0 | 0 |  |
| Average approaches per page | 4.0 | 4.0 |  |
| Share of children in an approach | 83% | 74% |  |
| Cost for a page | $0.0185 | $0.0418 |  |
| Estimated cost for all pages | $6.39 | $13.68 |  |

These targets are a first guess; a miss is a reason to look, not proof of a mistake.

| Page | Label | place 1 | place 2 | judge 1 | judge 2 |
|---|---|---|---|---|---|
| o8 | rivals | 8 | 7 | 8 | 8 |
| o480 | rivals | 3 | 4 | 4 | 3 |
| o540 | rivals | 5 | 5 | 4 | 4 |
| o471 | rivals | 4 | 4 | 5 | 5 |
| o567 | rivals | none | none | 2 | 2 |
| o318 | none | none | none | none | none |
| o607 | none | none | 2 | 4 | 3 |
| o15 | none | none | none | 5 | 4 |
| o267 | rivals | 3 | 3 | 3 | 3 |
| o218 | rivals | 4 | 5 | 4 | 4 |
| o263 | rivals | 3 | 3 | 3 | 3 |
| o332 | rivals | 3 | 3 | 4 | 4 |
| o1121 | rivals | 4 | 5 | 5 | 5 |
| o569 | none | none | none | none | none |
| o599 | rivals | 4 | 4 | 3 | 3 |
| o598 | rivals | 3 | 4 | 4 | 4 |
| o568 | none | none | none | none | none |
| o204 | none | none | none | none | none |
| o228 | none | none | none | none | none |
| o294 | unclear | none | none | 2 | 3 |

## o8 (labelled rivals; has an answer key)
What optimization target, if not sparsity, best yields interpretable decompositions without failures such as feature splitting, absorption and composition?

### place (claude-sonnet-5-5)
  Choice: Which training objective to use in place of a plain sparsity penalty to get interpretable latents without splitting, absorption or composition (approaches)
  • a5 Supervised or anchored training signals: Use labels, ontologies, known directions, token embeddings or factor supervision in the loss to tie latents to intended concepts.
      - o616: How can supervision from concept labels, annotations or ontologies in the training objective make dictionary latents align with intended concepts and resist splitting?
      - o182: Can supervised concept tokens in sparse autoencoders be extended to abstract, textural or globally distributed concepts for which spatial segmentation masks are hard to obtain?
      - o190: Can SAE training objectives that directly optimize controllability under sparsity yield utility-calibrated features without heavy post-hoc feature selection?
      - o238: Can concept dictionaries for supervised sparse auto-encoders be built automatically with large vision-language models at the scale of thousands of attributes?
      - c898: Does an alignment penalty enforcing equal average activation energy across modalities improve sparse autoencoder recovery of shared atoms on synthetic data with known ground truth, without hallucinating them?
      - c1483: Can a sparse autoencoder be trained on Transformer residual streams with a vocabulary-anchoring loss so that most decoder features lie close to token embeddings, giving each feature a nearest-token name?
      - c1677: Does fine-tuning a sparse autoencoder with a failure-prediction objective make its latent directions more class-specific without harming reconstruction or decoder orthogonality, in CLIP-B/16 on ImageNet-1K validation?
      - c1824: Can a TopK sparse autoencoder on a frozen self-supervised speech encoder be organised into linguistic and paralinguistic routes with factor-specific retention and suppression, as measured by independent probes?
      - c1827: Do cross-factor adversarial objectives contribute to suppressing speaker and phone information in the opposing routes of a routed sparse autoencoder on SPEAR features?
      - c2072: Can a sparse autoencoder be trained with palette-paired plots, using agreement and swapped reconstruction, to split visual token features into separate content and style banks?
      - o278: Would a lexical-identity penalty during sparse autoencoder training yield features that are monosemantic at the sense level?
  • a3 Nested and hierarchical objectives: Train dictionaries with nested or hierarchical losses so that features at several granularities are captured without absorption.
      - o615: How can nested or hierarchical training objectives be designed so that dictionaries capture features at several granularities without splitting, hedging or absorbing them?
      - o21: Can approaches such as meta-SAEs, attribution dictionary learning, group lasso or hierarchical sparse coding solve or mitigate feature absorption in sparse autoencoders?
  • a7 Masking and modified sparsity mechanisms: Keep a sparsity-style constraint but alter masking, selection rule, penalty form, structured groups or activation function.
      - o619: How do changes to the sparsity-enforcing mechanism (selection rule, penalty form or encoder score) affect interpretability, dead latents and probing performance?
      - c1061: Does masked-token training change sparse autoencoder performance on reconstruction and downstream interpretability benchmarks (sparse probing, targeted probe perturbation, spurious correlation removal)?
      - c1062: How does the masking probability used in training affect absorption and reconstruction in sparse autoencoders?
      - c1172: Are receptive fields of squared-projection (quadratic) latents exponentially smaller in high dimension than those of linear thresholded latents on the uniform sphere?
      - o26: Can an activation function that favors directions with large higher-order derivatives be implemented efficiently to handle locally flat, noise-robust regions of activation space?
      - o199: Can sparsity penalties be designed that align interacting latents to represent composite concepts rather than single-latent alignment?
  • a6 Information-theoretic and probabilistic objectives: Replace the sparsity penalty with entropy, InfoMax, monosemanticity-score, description-fidelity or dense and binary-continuous feature objectives.
      - o618: Which objectives that do not rely on a sparsity penalty (probabilistic, information-theoretic, binary or unmixing-based) can extract interpretable features from network activations?
      - c827: How do optimizer choice (SGD versus Adam) and learning rate affect final loss and feature quality when training an encoder with a log-sum-exp plus InfoMax objective on MNIST?
      - c946: Does adding a monosemanticity-score-based training loss to sparse autoencoders on frozen vision encoder features increase latent monosemanticity and class purity, and what does it cost in reconstruction quality?
      - c2059: Can a method that learns natural-language descriptions of specific behaviors from data yield descriptions that match their activation directions better than PCA, SAEs and expert taxonomies?
      - c2062: Which components of training soft prompts into behavior descriptions (prompt residualization, fidelity objective, language regularizer, cycle consistency) matter, and does optimizing beat selecting from LLM-generated candidates?
      - o185: Do sparse coders mixing binary and continuous features, with the mixture set in a data-dependent way, reduce unexplained variance and high-frequency features?
      - o148: Can feature-extraction methods be designed that find features that are not necessarily sparse, such as SAEs allocating capacity to dense subspaces?
      - o322: Do dense, partially negative subunit activations limit the interpretability of lossless linear disentanglement compared with sparse non-negative codes?
  • a4 Decorrelation and orthogonality penalties: Penalize overlap or correlation between latents or decoder directions so that features stay distinct and less redundant.
      - o1110: How can penalties that decorrelate latents or reduce overlap between feature directions improve the interpretability of decompositions and reduce redundancy and absorption?
      - o357: Does cross-sample consistency regularization suppress legitimate polysemanticity when distinct features have moderately aligned decoder directions?
  • a8 Temporal and contextual structure: Use the temporal and contextual structure of activations as an inductive bias or constraint on the decomposition.
      - o495: How can the temporal and contextual structure of activations be used as a constraint or inductive bias for decomposing them into interpretable latents?
  • a2 Changing reconstruction target or geometry: Change what the dictionary reconstructs, or the loss and coordinates it trains in, for example transcoders or end-to-end objectives.
      - o1109: How does changing what a dictionary is trained to reconstruct, or the geometry and loss it is trained in, affect the interpretability and recovery of its latents?
      - o265: Would combining weight regularization with end-to-end sparse dictionary learning objectives improve feature quality?
  • a1 Causal and gradient-aware objectives: Train or select latents using causal effects or gradients of the downstream loss, so they reflect features the network actually uses.
      - o1108: How can training objectives that use causal effects or gradients, rather than activation sparsity alone, make dictionary latents reflect features the network actually uses?
  shared:
      - o492: How do correlated, hierarchical or nested features lead sparsity-based decompositions to split, absorb or hedge features, and how does this change with dictionary width and sparsity level?
      - o493: What theoretical analysis can show when a reconstruction-plus-regularizer objective recovers true features and when it favors splitting, absorption or collapse?
      - o494: How does the loss landscape of a feature-decomposition objective, including its local minima, determine which features training actually finds?
      - o614: Why is sparsity an inadequate proxy for interpretability, and how do its failures show up in real sparse decompositions and in tests of their latents' causal effects?
      - o645: How can the interpretability of learned latents, and failure modes such as feature splitting, absorption and hedging, be measured reliably across dictionary widths, sparsity levels, layers and architectures?
      - o57: Does feature splitting and suboptimal training objectives explain why sparse autoencoders fail to learn fully general features for complex concepts such as answerability?
      - o165: How should the sparsity level (L0) of a sparse dictionary be chosen so that its latents recover the network's true features rather than mixtures of them?
      - o378: Are the training objectives of explicit L0-penalized sparse coding and TopK SAEs equivalent?
  other:
      - o121: Is the improved autointerpretability of structured dictionaries due to better sparse encoding or to better dictionaries themselves?
      - o52: Can sparse autoencoder architectures or training objectives be designed to avoid the frequency bias between discourse topics and linguistic patterns, rather than correcting it only at the explanation stage?
  second answer found 7 approach(es) vs 8

### judge (claude-opus-5-5)
  Choice: Which training objective to use in place of plain sparsity (approaches)
  • a3 Supervised or anchored training: Use concept labels, ontologies, routing or anchor directions in the loss so latents bind to intended concepts.
      - o616: How can supervision from concept labels, annotations or ontologies in the training objective make dictionary latents align with intended concepts and resist splitting?
      - o182: Can supervised concept tokens in sparse autoencoders be extended to abstract, textural or globally distributed concepts for which spatial segmentation masks are hard to obtain?
      - o238: Can concept dictionaries for supervised sparse auto-encoders be built automatically with large vision-language models at the scale of thousands of attributes?
      - c898: Does an alignment penalty enforcing equal average activation energy across modalities improve sparse autoencoder recovery of shared atoms on synthetic data with known ground truth, without hallucinating them?
      - c1483: Can a sparse autoencoder be trained on Transformer residual streams with a vocabulary-anchoring loss so that most decoder features lie close to token embeddings, giving each feature a nearest-token name?
      - c1677: Does fine-tuning a sparse autoencoder with a failure-prediction objective make its latent directions more class-specific without harming reconstruction or decoder orthogonality, in CLIP-B/16 on ImageNet-1K validation?
      - c1824: Can a TopK sparse autoencoder on a frozen self-supervised speech encoder be organised into linguistic and paralinguistic routes with factor-specific retention and suppression, as measured by independent probes?
      - c1827: Do cross-factor adversarial objectives contribute to suppressing speaker and phone information in the opposing routes of a routed sparse autoencoder on SPEAR features?
      - c2072: Can a sparse autoencoder be trained with palette-paired plots, using agreement and swapped reconstruction, to split visual token features into separate content and style banks?
      - o190: Can SAE training objectives that directly optimize controllability under sparsity yield utility-calibrated features without heavy post-hoc feature selection?
      - o278: Would a lexical-identity penalty during sparse autoencoder training yield features that are monosemantic at the sense level?
  • a1 Nested and hierarchical objectives: Train dictionaries with nested or hierarchical losses, such as Matryoshka levels or group structure, to capture several granularities.
      - o21: Can approaches such as meta-SAEs, attribution dictionary learning, group lasso or hierarchical sparse coding solve or mitigate feature absorption in sparse autoencoders?
      - o615: How can nested or hierarchical training objectives be designed so that dictionaries capture features at several granularities without splitting, hedging or absorbing them?
      - o121: Is the improved autointerpretability of structured dictionaries due to better sparse encoding or to better dictionaries themselves?
  • a7 Reworked sparsity mechanism: Keep sparsity but change its selection rule, penalty form, masking, activation function or latent form.
      - o619: How do changes to the sparsity-enforcing mechanism (selection rule, penalty form or encoder score) affect interpretability, dead latents and probing performance?
      - c1061: Does masked-token training change sparse autoencoder performance on reconstruction and downstream interpretability benchmarks (sparse probing, targeted probe perturbation, spurious correlation removal)?
      - c1062: How does the masking probability used in training affect absorption and reconstruction in sparse autoencoders?
      - c1172: Are receptive fields of squared-projection (quadratic) latents exponentially smaller in high dimension than those of linear thresholded latents on the uniform sphere?
      - o26: Can an activation function that favors directions with large higher-order derivatives be implemented efficiently to handle locally flat, noise-robust regions of activation space?
      - o199: Can sparsity penalties be designed that align interacting latents to represent composite concepts rather than single-latent alignment?
      - o378: Are the training objectives of explicit L0-penalized sparse coding and TopK SAEs equivalent?
  • a6 Non-sparsity objectives: Use probabilistic, information-theoretic, binary, dense or description-fidelity objectives instead of a sparsity penalty.
      - o618: Which objectives that do not rely on a sparsity penalty (probabilistic, information-theoretic, binary or unmixing-based) can extract interpretable features from network activations?
      - c827: How do optimizer choice (SGD versus Adam) and learning rate affect final loss and feature quality when training an encoder with a log-sum-exp plus InfoMax objective on MNIST?
      - c946: Does adding a monosemanticity-score-based training loss to sparse autoencoders on frozen vision encoder features increase latent monosemanticity and class purity, and what does it cost in reconstruction quality?
      - c2059: Can a method that learns natural-language descriptions of specific behaviors from data yield descriptions that match their activation directions better than PCA, SAEs and expert taxonomies?
      - c2062: Which components of training soft prompts into behavior descriptions (prompt residualization, fidelity objective, language regularizer, cycle consistency) matter, and does optimizing beat selecting from LLM-generated candidates?
      - o185: Do sparse coders mixing binary and continuous features, with the mixture set in a data-dependent way, reduce unexplained variance and high-frequency features?
      - o148: Can feature-extraction methods be designed that find features that are not necessarily sparse, such as SAEs allocating capacity to dense subspaces?
      - o322: Do dense, partially negative subunit activations limit the interpretability of lossless linear disentanglement compared with sparse non-negative codes?
  • a2 Decorrelation and overlap penalties: Add penalties that decorrelate latents or push feature directions apart to cut redundancy and absorption.
      - o1110: How can penalties that decorrelate latents or reduce overlap between feature directions improve the interpretability of decompositions and reduce redundancy and absorption?
      - o357: Does cross-sample consistency regularization suppress legitimate polysemanticity when distinct features have moderately aligned decoder directions?
  • a8 Temporal and contextual bias: Use the temporal and contextual structure of activations as a constraint when decomposing them.
      - o495: How can the temporal and contextual structure of activations be used as a constraint or inductive bias for decomposing them into interpretable latents?
  • a5 Changed reconstruction target: Change what the dictionary reconstructs, such as MLP input-output maps, or the loss and geometry it trains in.
      - o1109: How does changing what a dictionary is trained to reconstruct, or the geometry and loss it is trained in, affect the interpretability and recovery of its latents?
  • a4 Causal and gradient-aware objectives: Shape latents with causal effects, gradients or downstream loss rather than activation sparsity alone.
      - o1108: How can training objectives that use causal effects or gradients, rather than activation sparsity alone, make dictionary latents reflect features the network actually uses?
      - o265: Would combining weight regularization with end-to-end sparse dictionary learning objectives improve feature quality?
  shared:
      - o645: How can the interpretability of learned latents, and failure modes such as feature splitting, absorption and hedging, be measured reliably across dictionary widths, sparsity levels, layers and architectures?
      - o492: How do correlated, hierarchical or nested features lead sparsity-based decompositions to split, absorb or hedge features, and how does this change with dictionary width and sparsity level?
      - o493: What theoretical analysis can show when a reconstruction-plus-regularizer objective recovers true features and when it favors splitting, absorption or collapse?
      - o494: How does the loss landscape of a feature-decomposition objective, including its local minima, determine which features training actually finds?
      - o614: Why is sparsity an inadequate proxy for interpretability, and how do its failures show up in real sparse decompositions and in tests of their latents' causal effects?
      - o57: Does feature splitting and suboptimal training objectives explain why sparse autoencoders fail to learn fully general features for complex concepts such as answerability?
      - o165: How should the sparsity level (L0) of a sparse dictionary be chosen so that its latents recover the network's true features rather than mixtures of them?
  other:
      - o52: Can sparse autoencoder architectures or training objectives be designed to avoid the frequency bias between discourse topics and linguistic patterns, rather than correcting it only at the explanation stage?
  second answer found 8 approach(es) vs 8

## o480 (labelled rivals; has an answer key)
How do sparse dictionary methods carry over to multimodal and vision-language models, giving latents that reconstruct activations and support circuit analysis, steering and interpretation?

### place (claude-sonnet-5-5)
  Choice: Where the dictionary for vision-language activations comes from (reused, trained on multimodal data, or trained with alignment) (approaches)
  • a1 Reuse a text-trained SAE: Apply a sparse autoencoder trained on text to visual tokens, or adapt the visual side so it fits the frozen text dictionary.
      - c85: Can features from a sparse autoencoder trained on text be used to classify images when applied to activations of a vision-language model?
      - c1281: Can a text-trained sparse autoencoder of a frozen LLM be reused to interpret visual tokens in a LLaVA-style model by adding an SAE reconstruction loss to the projector training?
      - c1283: How well do different vision encoders (CLIP, I-JEPA, DINOv2) preserve patch-level spatial localization of concepts read out through a language SAE in a vision-language model?
      - c1284: Does steering localized visual tokens with text-SAE concept directions enable object removal and replacement in vision-language models better than vision-only SAE steering baselines?
  • a2 Train on multimodal data: Train sparse autoencoders or transcoders directly on activations of vision-language models, using image and text tokens.
      - c103: Can sparse autoencoders trained on multimodal data reconstruct multimodal LLM activations better than text-trained sparse autoencoders, and transfer to the base text-only LLM?
      - c388: Can sparse autoencoders trained jointly on image and text tokens of a vision-language model yield faithful, interpretable features, including for ImageNet class directions?
      - c969: Does training transcoders on multimodal data rather than text-only data reduce reconstruction error in a vision–language model's MLP layers, and how do dead latents vary with expansion factor and layer?
  • a3 Train with cross-modal alignment: Add an alignment constraint to the sparse autoencoder so text-side directions act on image tokens.
      - c1462: Does a sparse autoencoder with a cross-modal alignment constraint yield text-side feature directions that steer generation from image tokens in vision-language models, compared with unaligned sparse autoencoders and heuristic baselines?
      - c1465: Do sparse-autoencoder steering effects with cross-modal alignment transfer to other vision-language architectures, including a mixture-of-experts model?
      - o943: Does SAE steering success in vision-language models depend on where the SAE sits (vision encoder vs language-model layer), on a cross-modal alignment constraint, and on the success criterion used?
  other:
      - c670: Do sparse autoencoder features of a large multimodal model include many low-level visual perception features, unlike those found in language models?
      - c968: Can circuit tracing with per-layer transcoders and attribution graphs be applied to a vision–language model to produce interpretable, causally validated circuits for multimodal tasks?
      - c970: How do visual and semantic concepts get represented and integrated across layers of a vision–language model such as Gemma-3-4B-it?
      - c971: What internal circuit mechanisms underlie image-based arithmetic and the six-finger hallucination in a vision–language model?
      - c1023: Does zero-ablating task-selective SAE features at a mid-decoder layer change model predictions in a vision-language model, despite being a tiny fraction of the dictionary?
      - c1258: Do transcoder-based attributions identify image-patch-to-token pathways in a vision-language model more faithfully than sparse autoencoder attributions, as measured by patch ablation and image-region alignment?
      - c1463: How do additive steering and suppression with sparse-autoencoder features vary across layer depth in LLaVA-v1.6-Mistral-7B?
      - c1464: Does the best layer for linear probing of image-caption matching also give the best steering success in a vision-language model?
      - c1842: Does removing the image input change which training examples are most influential for a vision-language model's prediction more than it changes the latent features carrying that influence?
  second answer found 4 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: Which dictionary to use for a vision-language model's activations (approaches)
  • a2 SAEs trained on multimodal data: Train sparse autoencoders directly on the vision-language model's image and text token activations.
      - c103: Can sparse autoencoders trained on multimodal data reconstruct multimodal LLM activations better than text-trained sparse autoencoders, and transfer to the base text-only LLM?
      - c388: Can sparse autoencoders trained jointly on image and text tokens of a vision-language model yield faithful, interpretable features, including for ImageNet class directions?
      - c670: Do sparse autoencoder features of a large multimodal model include many low-level visual perception features, unlike those found in language models?
      - c1023: Does zero-ablating task-selective SAE features at a mid-decoder layer change model predictions in a vision-language model, despite being a tiny fraction of the dictionary?
      - c1258: Do transcoder-based attributions identify image-patch-to-token pathways in a vision-language model more faithfully than sparse autoencoder attributions, as measured by patch ablation and image-region alignment?
      - c1462: Does a sparse autoencoder with a cross-modal alignment constraint yield text-side feature directions that steer generation from image tokens in vision-language models, compared with unaligned sparse autoencoders and heuristic baselines?
      - o943: Does SAE steering success in vision-language models depend on where the SAE sits (vision encoder vs language-model layer), on a cross-modal alignment constraint, and on the success criterion used?
  • a4 Cross-modally aligned SAEs: Add an alignment constraint so text-side feature directions also act on image tokens, enabling cross-modal steering.
      - c1462: Does a sparse autoencoder with a cross-modal alignment constraint yield text-side feature directions that steer generation from image tokens in vision-language models, compared with unaligned sparse autoencoders and heuristic baselines?
      - c1463: How do additive steering and suppression with sparse-autoencoder features vary across layer depth in LLaVA-v1.6-Mistral-7B?
      - c1464: Does the best layer for linear probing of image-caption matching also give the best steering success in a vision-language model?
      - c1465: Do sparse-autoencoder steering effects with cross-modal alignment transfer to other vision-language architectures, including a mixture-of-experts model?
      - o943: Does SAE steering success in vision-language models depend on where the SAE sits (vision encoder vs language-model layer), on a cross-modal alignment constraint, and on the success criterion used?
  • a3 Multimodal transcoders: Train per-layer transcoders on multimodal data to replace MLP layers and build attribution graphs of circuits.
      - c968: Can circuit tracing with per-layer transcoders and attribution graphs be applied to a vision–language model to produce interpretable, causally validated circuits for multimodal tasks?
      - c969: Does training transcoders on multimodal data rather than text-only data reduce reconstruction error in a vision–language model's MLP layers, and how do dead latents vary with expansion factor and layer?
      - c970: How do visual and semantic concepts get represented and integrated across layers of a vision–language model such as Gemma-3-4B-it?
      - c971: What internal circuit mechanisms underlie image-based arithmetic and the six-finger hallucination in a vision–language model?
      - c1258: Do transcoder-based attributions identify image-patch-to-token pathways in a vision-language model more faithfully than sparse autoencoder attributions, as measured by patch ablation and image-region alignment?
  • a1 Reuse a text-trained SAE: Apply a sparse autoencoder trained on the language model's text activations to visual tokens, sometimes fitting the projector to it.
      - c85: Can features from a sparse autoencoder trained on text be used to classify images when applied to activations of a vision-language model?
      - c103: Can sparse autoencoders trained on multimodal data reconstruct multimodal LLM activations better than text-trained sparse autoencoders, and transfer to the base text-only LLM?
      - c1281: Can a text-trained sparse autoencoder of a frozen LLM be reused to interpret visual tokens in a LLaVA-style model by adding an SAE reconstruction loss to the projector training?
      - c1283: How well do different vision encoders (CLIP, I-JEPA, DINOv2) preserve patch-level spatial localization of concepts read out through a language SAE in a vision-language model?
      - c1284: Does steering localized visual tokens with text-SAE concept directions enable object removal and replacement in vision-language models better than vision-only SAE steering baselines?
  other:
      - c1842: Does removing the image input change which training examples are most influential for a vision-language model's prediction more than it changes the latent features carrying that influence?
  other choice: How to steer the model with latent features
  second answer found 3 approach(es) vs 4

## o540 (labelled rivals; has an answer key)
How can features be grouped into coherent modules or clusters using similarity or interaction measures that reflect how the network uses them?

### place (claude-sonnet-5-5)
  Choice: Which similarity or interaction measure to use for grouping features into modules (approaches)
  • a1 Decoder-vector similarity clustering: Cluster features by how similar their decoder (dictionary) vectors are, then check whether groups share function or jointly encode a component.
      - c608: Do protein sparse autoencoder features with similar dictionary vectors form clusters sharing biological function with distinct specializations?
      - o88: Can interpretability methods that find multidimensional features, such as clustering sparse autoencoder features or extracting mutually sparse sets of dense latents, recover component features better than standard sparse autoencoders?
  • a4 Decoder latent correlations: Use correlations between the decoder latents of a sparse autoencoder to reveal how the underlying model features relate.
      - o166: Can correlations between the decoder latents of a sparse autoencoder reveal the correlational structure between underlying model features?
  • a5 Overlapping community detection: Find communities in which one neuron can belong to several groups at once, rather than assigning each neuron to a single cluster.
      - o1032: Does allowing overlapping communities, so a neuron can belong to several groups, improve discovery of neuron groups in language models?
  • a3 Pairwise interaction clustering: Group crosscoder features by a pairwise interaction metric between them, using a clustering algorithm over those interactions.
      - c1380: Does clustering crosscoder features by their pairwise interaction metric produce semantically meaningful feature clusters in a small language model?
  • a2 Semantic distance clustering: Cluster features with an optimal-transport semantic distance so they merge into supernodes that compress a feature circuit.
      - c1299: Can feature circuits from SAEs be automatically compressed into interpretable supernodes by clustering features with an optimal-transport semantic distance?
  second answer found 5 approach(es) vs 5

### judge (claude-opus-5-5)
  Choice: Which similarity or interaction measure to group features by (approaches)
  • a2 Decoder-latent correlations: Use correlations between sparse autoencoder decoder latents to expose how underlying model features relate.
      - o166: Can correlations between the decoder latents of a sparse autoencoder reveal the correlational structure between underlying model features?
  • a1 Decoder-vector similarity: Group features whose dictionary (decoder) vectors point in similar directions.
      - c608: Do protein sparse autoencoder features with similar dictionary vectors form clusters sharing biological function with distinct specializations?
  • a3 Optimal-transport semantic distance: Cluster circuit features by an optimal-transport semantic distance into interpretable supernodes.
      - c1299: Can feature circuits from SAEs be automatically compressed into interpretable supernodes by clustering features with an optimal-transport semantic distance?
  • a4 Pairwise feature interaction: Cluster crosscoder features by a metric of how strongly pairs of features interact.
      - c1380: Does clustering crosscoder features by their pairwise interaction metric produce semantically meaningful feature clusters in a small language model?
  other:
      - o88: Can interpretability methods that find multidimensional features, such as clustering sparse autoencoder features or extracting mutually sparse sets of dense latents, recover component features better than standard sparse autoencoders?
      - o1032: Does allowing overlapping communities, so a neuron can belong to several groups, improve discovery of neuron groups in language models?
  other choice: Whether to recover multidimensional features by clustering SAE features or by extracting mutually sparse dense latents
  second answer found 4 approach(es) vs 4

## o471 (labelled rivals; has an answer key)
How well do sparse dictionary methods transfer to image generation models, giving interpretable latents that can causally steer, edit or erase content in generated images?

### place (claude-sonnet-5-5)
  Choice: How to decompose a diffusion model's representations into steerable, interpretable features (approaches)
  • a1 Standard sparse autoencoders: Train unsupervised sparse autoencoders on internal or text-encoder activations, then read, switch, add or suppress their latents.
      - c4: Can sparse autoencoders trained on transformer block updates of a few-step text-to-image diffusion model (SDXL Turbo) learn interpretable features that causally influence image generation?
      - c5: Do sparse autoencoders trained on one-step SDXL Turbo generalize without retraining to its four-step setting, the multi-step SDXL base model, and Flux-schnell?
      - c140: Can a sparse autoencoder with timestep-dependent modulation reconstruct Diffusion Transformer activations across denoising timesteps while preserving diffusion loss better than standard sparse autoencoders?
      - c141: Do sparse features from a pretrained Diffusion Transformer (PixArt-alpha) organize hierarchically into 3D-structure, object-class and fine-grained semantic levels?
      - c142: Can manipulating sparse autoencoder latents in a Diffusion Transformer's penultimate layer support controllable image editing, style transfer and safe NSFW content removal without large quality loss?
      - c368: Do sparse autoencoders trained on residual stream activations of a large text-to-image diffusion transformer (FLUX.1) give features that reconstruct well and are more interpretable than MLP neurons?
      - c370: Can sparse autoencoder features be used to steer image generation in a large text-to-image diffusion transformer through activation addition?
      - c372: Why do sparse autoencoders trained on FLUX.1 residual streams yield mostly dead features, and does whitening the inputs with PCA fix it?
      - c495: Can sparse autoencoder features from a diffusion model's text encoder be used to steer generated images toward interpretable semantic attributes?
      - c776: Can sparse autoencoders trained on text-to-image diffusion features at different noise levels, combined with causal discovery, recover a hierarchical concept graph from coarse to fine concepts?
      - c777: Does steering concepts from a hierarchical concept graph at their matching diffusion timestep improve concept removal and image editing in text-to-image models compared with non-hierarchical sparse autoencoder steering?
      - c837: Do a few top-ranked sparse latent dimensions in a diffusion U-Net sparse autoencoder carry enough information to linearly classify human-defined facial attributes on CelebA-HQ?
      - c1141: Does disentangling a layer with sparse autoencoders make optimized feature visualizations more interpretable than optimizing raw layer channels in a latent diffusion model?
      - c1680: Can sparse-autoencoder feature-level intervention erase nudity and celebrity identities in DiT-based text-to-video models more effectively than existing erasure methods while preserving non-target content?
      - c1745: Can suppressing localized sparse autoencoder features during denoising erase object, nudity and style concepts from SDXL generations?
  • a4 Gradient-based direction recovery: Backpropagate differences between samples of a fixed prompt to recover local directions, then decompose them with PCA or sparse autoencoders.
      - c916: Can the local structure of the family of image distributions a text-to-image diffusion model produces be recovered by backpropagating differences between samples of a fixed prompt, and then decomposed with PCA or sparse autoencoders?
      - c917: Do directions recovered from the diffusion model's own gradients expose a wider range of concept-relevant variation than directions derived from external CLIP image embeddings, in SDXL-DMD?
      - c918: Can adding recovered conditioning directions mitigate mode collapse in distilled text-to-image diffusion models without retraining, as measured by FID against the teacher model?
  • a3 Supervised sparse latents: Align or learn sparse codes with concept labels so that individual latents map to named concept directions for editing.
      - c836: Can supervised alignment of sparse autoencoder latents on frozen diffusion U-Net bottleneck activations yield concept-specific directions that steer images with fewer unintended changes than existing editing methods?
      - c860: Can feature-level intervention on a supervised sparse latent space (removing, inserting or swapping concepts) edit images from Stable Diffusion 3.5 without changing the prompt text?
  • a2 Inference-time dictionary: Build a dictionary directly from data-point activations and encode new activations with gradient pursuit instead of training an encoder.
      - c369: Does inference-time decomposition of activations (dictionary built from data points, gradient-pursuit encoding) match sparse autoencoders in reconstruction and interpretability on a diffusion transformer?
  other:
      - c1422: Does the balance between text-driven and image-driven computation shift across denoising steps in multimodal diffusion transformers, and when must semantic interventions be applied?
      - o396: How can a compact and precise set of sparse features be localized for distributed concepts such as global visual styles?
  second answer found 4 approach(es) vs 4

### judge (claude-opus-5-5)
  Choice: How to build the sparse decomposition of a diffusion model's internals (approaches)
  • a1 Standard sparse autoencoders: Train unsupervised sparse autoencoders on fixed-layer activations, then probe, visualize, steer or suppress their latents.
      - c4: Can sparse autoencoders trained on transformer block updates of a few-step text-to-image diffusion model (SDXL Turbo) learn interpretable features that causally influence image generation?
      - c5: Do sparse autoencoders trained on one-step SDXL Turbo generalize without retraining to its four-step setting, the multi-step SDXL base model, and Flux-schnell?
      - c141: Do sparse features from a pretrained Diffusion Transformer (PixArt-alpha) organize hierarchically into 3D-structure, object-class and fine-grained semantic levels?
      - c142: Can manipulating sparse autoencoder latents in a Diffusion Transformer's penultimate layer support controllable image editing, style transfer and safe NSFW content removal without large quality loss?
      - c368: Do sparse autoencoders trained on residual stream activations of a large text-to-image diffusion transformer (FLUX.1) give features that reconstruct well and are more interpretable than MLP neurons?
      - c369: Does inference-time decomposition of activations (dictionary built from data points, gradient-pursuit encoding) match sparse autoencoders in reconstruction and interpretability on a diffusion transformer?
      - c370: Can sparse autoencoder features be used to steer image generation in a large text-to-image diffusion transformer through activation addition?
      - c372: Why do sparse autoencoders trained on FLUX.1 residual streams yield mostly dead features, and does whitening the inputs with PCA fix it?
      - c495: Can sparse autoencoder features from a diffusion model's text encoder be used to steer generated images toward interpretable semantic attributes?
      - c837: Do a few top-ranked sparse latent dimensions in a diffusion U-Net sparse autoencoder carry enough information to linearly classify human-defined facial attributes on CelebA-HQ?
      - c1141: Does disentangling a layer with sparse autoencoders make optimized feature visualizations more interpretable than optimizing raw layer channels in a latent diffusion model?
      - c1680: Can sparse-autoencoder feature-level intervention erase nudity and celebrity identities in DiT-based text-to-video models more effectively than existing erasure methods while preserving non-target content?
      - c1745: Can suppressing localized sparse autoencoder features during denoising erase object, nudity and style concepts from SDXL generations?
  • a5 Gradient-derived decomposition: Recover directions by backpropagating differences between samples of one prompt, then decompose them with PCA or autoencoders.
      - c916: Can the local structure of the family of image distributions a text-to-image diffusion model produces be recovered by backpropagating differences between samples of a fixed prompt, and then decomposed with PCA or sparse autoencoders?
      - c917: Do directions recovered from the diffusion model's own gradients expose a wider range of concept-relevant variation than directions derived from external CLIP image embeddings, in SDXL-DMD?
      - c918: Can adding recovered conditioning directions mitigate mode collapse in distilled text-to-image diffusion models without retraining, as measured by FID against the teacher model?
  • a2 Timestep-aware sparse autoencoders: Make the dictionary depend on the denoising timestep, by modulation or per-noise-level training, and steer at matching steps.
      - c140: Can a sparse autoencoder with timestep-dependent modulation reconstruct Diffusion Transformer activations across denoising timesteps while preserving diffusion loss better than standard sparse autoencoders?
      - c776: Can sparse autoencoders trained on text-to-image diffusion features at different noise levels, combined with causal discovery, recover a hierarchical concept graph from coarse to fine concepts?
      - c777: Does steering concepts from a hierarchical concept graph at their matching diffusion timestep improve concept removal and image editing in text-to-image models compared with non-hierarchical sparse autoencoder steering?
  • a4 Supervised sparse codes: Align sparse latents or codes with labelled concepts so that each concept maps to a specific editable direction.
      - c836: Can supervised alignment of sparse autoencoder latents on frozen diffusion U-Net bottleneck activations yield concept-specific directions that steer images with fewer unintended changes than existing editing methods?
      - c860: Can feature-level intervention on a supervised sparse latent space (removing, inserting or swapping concepts) edit images from Stable Diffusion 3.5 without changing the prompt text?
  • a3 Inference-time data dictionary: Build the dictionary from sampled data points and encode activations by gradient pursuit, with no autoencoder training.
      - c369: Does inference-time decomposition of activations (dictionary built from data points, gradient-pursuit encoding) match sparse autoencoders in reconstruction and interpretability on a diffusion transformer?
  shared:
      - c1422: Does the balance between text-driven and image-driven computation shift across denoising steps in multimodal diffusion transformers, and when must semantic interventions be applied?
  other:
      - o396: How can a compact and precise set of sparse features be localized for distributed concepts such as global visual styles?
  second answer found 5 approach(es) vs 5

## o567 (labelled rivals; has an answer key)
How can finetuning, pruning or merging of existing pretrained models make their weights sparser or more modular, so that behaviors concentrate in compact, separable components?

### place (claude-sonnet-5-5)
  No rivals: Each child tests a different side of making weights sparser or more modular — low-rank finetuning, merging separately finetuned models, pruning vision transformers, and pruning plus an adapter for circuits — and no one of them would answer the goal in place of the others.
  second answer also found no rivals

### judge (claude-opus-5-5)
  Choice: How to concentrate a behavior into a smaller circuit after pretraining (approaches)
  • a2 Edge pruning with an adapter: Briefly post-train with iterative pruning of circuit edges plus a low-rank adapter to condense a behavior into fewer edges.
      - c1655: Can post-training with iterative edge pruning and a low-rank adapter concentrate a behavior into a smaller faithful circuit than frozen-weight discovery, across four token-level behaviors and eight language models?
  • a1 Unstructured weight pruning: Prune individual weights of a pretrained model after training, then check whether class circuits shrink or separate.
      - c1006: Does unstructured post-training pruning make class circuits smaller or less shared in pretrained vision transformers, and does it make weights more modular, relative to a finetuned dense control?
  other:
      - c614: Can independently fine-tuned small translation models be merged into a larger one by concatenating neuron-dimension parameters, without further training?
      - c705: Can a rank-1 LoRA adapter on all projection matrices recover most of the reasoning benchmark gains of a full-parameter finetune of Qwen-2.5-32B-Instruct?
  second answer found 2 approach(es) vs 2

## o318 (labelled none; has an answer key)
How can attention superposition and weight-superposition interference be addressed for understanding circuits?

### place (claude-sonnet-5-5)
  No rivals: The children address different sides of the goal: two cover attention superposition (a toy-model theory and its empirical check on real models) and one covers weight-superposition interference, so answering one fully still leaves the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The singular-vector studies (one theoretical, one empirical check of the same method) address attention superposition, while parameter decomposition addresses weight-superposition interference, so both remain needed.
  second answer also found no rivals

## o607 (labelled none; has an answer key)
How can benchmarks measure whether sparse dictionary latents separate, detect and steer distinct concepts, including word senses and other known concepts?

### place (claude-sonnet-5-5)
  No rivals: Each child covers a different side of the goal (word-sense separation, detection and steering at scale, recovery against probe ground truth, single-feature backdoor isolation, and the labelling-quality gap), so fully answering one still leaves the others needed.
  second answer disagreed on whether there are rivals (none then rivals)

### judge (claude-opus-5-5)
  Choice: Where the ground-truth concept labels for scoring latents come from (approaches)
  • a2 LLM-generated concept data: Generate labelled examples from natural-language concept descriptions, then score detection and steering on them.
      - c41: Can a benchmark built from LLM-generated synthetic data evaluate concept detection and steering methods at SAE scale for arbitrary natural-language concept descriptions?
      - o34: Does the performance of SAEs on concept detection and steering improve when better feature-labelling methods produce less shallow concept descriptions?
  • a1 Word senses in context: Score latents against polysemous words whose meaning in each context is already known.
      - c26: Can a model-independent benchmark built from polysemous words in different contexts measure whether sparse autoencoder features separate word meanings?
      - c1033: Do pre-trained sparse autoencoders on GPT-2 and Pythia-410M learn features that blend multiple senses of the same word?
  • a4 Known trigger inputs: Score one feature by its precision, recall and false positive rate on inputs with a known backdoor trigger.
      - c1156: Can the quality of a single sparse-autoencoder feature at isolating backdoor-triggered activations be quantified with a metric combining precision, recall and false positive rate?
  • a3 Supervised probe reference: Compare features with concept posteriors from linear probes trained on counterfactual pairs.
      - c153: Can sparse autoencoders be evaluated for concept recovery by correlating their features with posteriors estimated from supervised linear probes on counterfactual pairs?
  second answer found 3 approach(es) vs 4

## o15 (labelled none)
Is the superposition hypothesis fundamentally valid, and how do networks compute natively on features in superposition?

### place (claude-sonnet-5-5)
  No rivals: The children cover different necessary sides of the goal (empirical validity, capacity bounds, native computation, measurement, recovery, scaling, downstream effects), so answering one fully would still leave the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  Choice: How to bound how many features a network of given width can hold (approaches)
  • a2 Combinatorial packing and collisions: Limit feature count by how many coding patterns can be packed into the weights before features collide.
      - o621: How many features can a network of a given width represent, and what limits feature count under sparsity and tolerated interference?
      - c639: Is the accuracy gain from widening at fixed non-zero parameter count associated with reduced feature interference (higher feature capacity, lower neuron cosine similarity) in small networks?
  • a3 Near-orthogonal direction packing: Count how many near-orthogonal directions a representation space supports under a tolerated deviation from orthogonality.
      - o486: How many near-orthogonal directions can real language models' representation spaces support, and what determines how much deviation from orthogonality they tolerate?
  • a1 Information-theoretic bit bounds: Bound representation length in bits via the dual VC dimension of the readouts to be preserved, then translate to feature limits.
      - c1917: Can a single deterministic encoder-decoder pair represent inputs with error at most ε for every function in a binary class using O(d* log(1/ε)) bits, where d* is the dual VC dimension?
      - c1918: Is O(d* log(1/ε)) bits worst-case optimal for deterministic universal representations of binary function classes, and what lower bounds hold for a fixed class?
      - c1919: How many unlabeled samples are needed to learn a universal representation of a binary function class when the input distribution is unknown, and how does this trade off against representation length?
      - c1921: Does the greedy construction's representation size on products of thresholds grow in proportion to d* log(1/ε) as the error target shrinks?
      - c1922: Is universality of a representation equivalent to near-optimal agnostic learning and to multicalibration of the conditional-mean predictor, and does maximizing joint entropy over selected functions give a universal representation?
      - o673: How do learning-theoretic bit bounds for representations that preserve a whole family of readouts translate into limits on how many sparse features a network of a given width can hold in superposition?
  • a5 Causal-intervention capacity: Define capacity by counting features that pass an intervention test rather than features whose values can be recovered.
      - o387: What capacity can be defined for causally relevant features, counted by an intervention test rather than recovery of values?
  • a4 Sparsity-aware width bounds: Predict a minimum width from feature sparsity and importance, and test which features drop out of narrower distilled students.
      - o281: Do individual sparse-autoencoder features of a teacher language model drop out of distilled students in order of importance, as the width-bound theory predicts?
  other:
      - o81: Why does gradient descent converge to overlapping polysemantic codes rather than monosemantic neurons when a network has more neurons than features?
      - c483: Does suppressing interference with a superlinear activation (Softmax Linear Unit) reduce accuracy differently across bottleneck architectures in low-parameter image classifiers trained on CIFAR-10?
      - c484: How do feature-map alignment patterns (pairwise orthogonality across channels) change when interference is suppressed in low-parameter vision bottleneck networks?
      - o225: How can the amount of superposition in a trained network layer be measured when ground-truth features are unknown?
      - c788: How do dropout and compression of algorithmic-task transformers affect the amount of superposition a network exhibits?
      - c790: How does the number of effective features vary across layers and component types in Pythia-70M?
      - c1000: When features are correlated, as in bag-of-words text data, can non-linear autoencoders use interference constructively rather than only filtering it, and does this account for semantic clusters and cyclic structure?
      - c1001: Under what conditions does weight decay with a tight bottleneck favor low-rank constructive-interference solutions over unit-norm interference-filtering solutions in non-linear autoencoders?
      - c1003: Can a bag-of-words autoencoder setting on internet text provide realistic feature correlations with known ground-truth features for studying superposition?
      - o268: When does constructive interference versus ReLU-based interference filtering dominate in non-linear autoencoders on correlated data?
      - c1125: Is closeness to the rank–trace cross-talk floor under pseudoinverse readout evidence of learned structure in an overcomplete code, or do unstructured random codes of the same shape also attain it?
      - c1203: Can a single-layer transformer with learnable embeddings memorize N subjects across R relations with shared attributes using embedding dimension logarithmic in N, and does gradient descent find this structure?
      - o304: Can the lower bound on parameters for k-hop recall without chain-of-thought be tightened when embedding dimension is intermediate between R and R^k?
      - c1439: Does a superposed (non-orthogonal) weight matrix in a one-layer autoencoder with sparse inputs achieve lower reconstruction loss than orthogonal or linear solutions?
      - c1460: Does the perturbation-sensitivity exponent decrease toward 2 as perturbation directions are rotated away from known true features in a toy denoising network that computes in superposition?
      - o351: Can toy models of error correction with standard activation functions and deeper architectures reproduce the sensitivity exponents measured in LLMs?
      - o352: Do activation plateaus reflect error correction, or learned robustness such as broad basins of attraction or off-manifold perturbations being mapped back onto a lower-dimensional activation manifold?
      - c1688: Can superposition be defined on overlapping feature directions plus a recovery criterion, separating it from coordinate-dependent polysemanticity, and measured with a count of recoverable features per dimension?
      - c1689: Which previously stated open problems about superposition and dictionary learning have been answered, partly answered or left open by later work?
      - o485: What empirical evidence shows that real networks store features as sparse, nearly orthogonal directions in superposition, rather than the pattern being an artifact of the analysis method?
      - o489: Do trained toy models genuinely compute in superposition, and what mechanisms do they use instead?
      - o620: How do networks compute natively on features held in superposition, and what limits the accuracy of that computation?
      - o1105: How do decomposition and readout methods recover superposed features, and under what conditions can they do so reliably?
      - o1106: How do superposition and its onset depend on model scale and architecture, such as width, depth, topology and expert structure?
      - o1107: What downstream consequences does superposition have for model robustness, editing, learning, reasoning and efficiency?
  other choice: How to measure the amount of superposition in a layer without ground-truth features
  second answer found 4 approach(es) vs 5

## o267 (labelled rivals; has an answer key)
How can groups of hidden units be identified and decomposed by their causal contribution to the network's output, rather than by their activations alone?

### place (claude-sonnet-5-5)
  Choice: How to find and group hidden units by their causal contribution to the output (approaches)
  • a1 Sparse-autoencoder contribution modes: Split hidden units' contributions to the output into modes with sparse autoencoders, then interpret and perturb them.
      - c992: Can sparse autoencoders decomposing hidden-unit contributions to output yield modes that correlate with output classes and guide causal ablation or preservation of channels in ResNet-50 on ImageNet?
      - c993: How do the sparsity, dimensionality, and correlation of positive and negative effects of hidden-channel contributions to output change across layers of ResNet-50 compared with activations?
      - c994: Can contribution maps in input space visualize which image features each contribution mode uses to drive a classification output in ResNet-50?
      - c995: Can decomposing hidden-unit contributions in convolutional network models of retinal ganglion cells reveal combinations of interneuron modes that generate dynamic receptive fields?
      - c996: Does contribution decomposition applied to token, MLP and attention layers of a Vision Transformer (ViT-B) yield modes useful for targeted perturbation?
  • a2 Game-theoretic neuron coalitions: Treat neurons as players in a hedonic game and form stable coalitions whose joint ablation effects are non-additive.
      - c2151: Do neuron groups found with a game-theoretic coalition method (hedonic game, PAC-Top-Cover) show stronger functional importance, feature alignment and predictivity than clustering baselines in LoRA-tuned LLM rerankers?
      - c2152: Can groups of neurons with non-additive joint ablation effects be identified efficiently in transformer MLP layers using game-theoretic stable coalition formation with probabilistic stability guarantees?
  • a3 Class-reconstruction saliency and ranked ablation: Rank channels by how their energy concentrates in class-relevant regions from class reconstructions, then ablate them.
      - c1123: Do class-reconstruction saliency maps and region-ranked channel ablations identify image regions and channels that causally influence a CNN classifier's predictions?
  second answer found 3 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: How to find groups of hidden units by their causal contribution (approaches)
  • a1 Sparse decomposition of contributions: Factor each hidden unit's contribution to the output into sparse modes instead of factoring raw activations.
      - c992: Can sparse autoencoders decomposing hidden-unit contributions to output yield modes that correlate with output classes and guide causal ablation or preservation of channels in ResNet-50 on ImageNet?
      - c993: How do the sparsity, dimensionality, and correlation of positive and negative effects of hidden-channel contributions to output change across layers of ResNet-50 compared with activations?
      - c994: Can contribution maps in input space visualize which image features each contribution mode uses to drive a classification output in ResNet-50?
      - c995: Can decomposing hidden-unit contributions in convolutional network models of retinal ganglion cells reveal combinations of interneuron modes that generate dynamic receptive fields?
      - c996: Does contribution decomposition applied to token, MLP and attention layers of a Vision Transformer (ViT-B) yield modes useful for targeted perturbation?
  • a2 Game-theoretic neuron coalitions: Treat neurons as players in a hedonic game and form stable coalitions whose joint ablation effects are non-additive.
      - c2151: Do neuron groups found with a game-theoretic coalition method (hedonic game, PAC-Top-Cover) show stronger functional importance, feature alignment and predictivity than clustering baselines in LoRA-tuned LLM rerankers?
      - c2152: Can groups of neurons with non-additive joint ablation effects be identified efficiently in transformer MLP layers using game-theoretic stable coalition formation with probabilistic stability guarantees?
  • a3 Region-ranked channel attribution: Rank channels by regional energy from class-reconstruction saliency and ablate them to test their effect on predictions.
      - c1123: Do class-reconstruction saliency maps and region-ranked channel ablations identify image regions and channels that causally influence a CNN classifier's predictions?
  second answer found 3 approach(es) vs 3

## o218 (labelled rivals; has an answer key)
How can the deviation between a network and an extracted or edited surrogate be bounded with explicit, machine-checkable guarantees?

### place (claude-sonnet-5-5)
  Choice: What kind of guarantee to use for bounding a surrogate's deviation from the network (approaches)
  • a4 Solver-checked circuit claims: Turn claims about a circuit or its edited version into solver queries that are checked against the original model.
      - o601: How can claims that a circuit, or an edited version of it, captures a network's behaviour be checked with explicit guarantees against the original model?
  • a3 Feature-based proof and statistical bounds: Derive compact-proof or generalization-style certificates through sparse crosscoder or SAE features, and study what makes them tight.
      - o333: What interaction metrics apply to non-MLP nonlinearities in crosscoder features, such as attention and layer normalization?
      - c1436: How does the choice of SAE insertion layer affect certifiability of Llama-3-8B, and is the effect due to reconstruction fidelity or downstream error amplification?
      - c1437: Are tighter late-layer certificates in Llama-3-8B accompanied by SAE features whose vocabulary projections align better with the model's next-token behavior?
  • a1 Finite-trace certified extraction: Extract surrogate blocks and certify their error, coverage and artifact hashes on evaluated prompts, then check the stitched model against the original.
      - c731: Can residual blocks of pretrained decoder-only transformers be extracted as explicit surrogates with machine-checkable certificates of error, coverage and artifact hashes?
      - c732: Does a TinyLlama-1.1B-Chat model stitched from extracted blocks reproduce the original model's perplexity and next-token behaviour on stress prompts and shifted prompt sets?
  • a2 Worst-case reachability verification: Adapt neural-network verifiers with reachability analysis to upper-bound the surrogate's deviation under semantics-preserving adversarial inputs.
      - c1715: Can the faithfulness gap between a language model's MLP or residual stream and its sparse autoencoder or transcoder be formally upper-bounded under semantics-preserving adversarial inputs?
  shared:
      - o600: How tight can certified bounds on the deviation between a network and its extracted or substituted surrogate be made, so that they are non-vacuous for real language models?
  other:
      - o394: How can the individual components of a model and its replacement networks be aligned automatically while obtaining tight difference sets without sacrificing model capabilities?
  second answer found 5 approach(es) vs 4

### judge (claude-opus-5-5)
  Choice: Which kind of certificate bounds the surrogate's deviation (approaches)
  • a2 Statistical certificate via SAE proxy: Bound the frozen model's population risk post hoc through its SAE-reconstructed activations at practical sample sizes.
      - c1436: How does the choice of SAE insertion layer affect certifiability of Llama-3-8B, and is the effect due to reconstruction fidelity or downstream error amplification?
      - c1437: Are tighter late-layer certificates in Llama-3-8B accompanied by SAE features whose vocabulary projections align better with the model's next-token behavior?
  • a1 Trace-based extraction certificates: Extract blocks as explicit surrogates with checkable error, coverage and hash certificates evaluated on finite prompt traces.
      - c731: Can residual blocks of pretrained decoder-only transformers be extracted as explicit surrogates with machine-checkable certificates of error, coverage and artifact hashes?
      - c732: Does a TinyLlama-1.1B-Chat model stitched from extracted blocks reproduce the original model's perplexity and next-token behaviour on stress prompts and shifted prompt sets?
  • a4 Compact proofs from crosscoders: Build a compact proof of model performance from a sparse crosscoder and read its error term as feature interactions.
      - o333: What interaction metrics apply to non-MLP nonlinearities in crosscoder features, such as attention and layer normalization?
  • a3 Worst-case reachability verification: Adapt neural network verifiers with reachability analysis to bound the faithfulness gap under adversarial inputs.
      - c1715: Can the faithfulness gap between a language model's MLP or residual stream and its sparse autoencoder or transcoder be formally upper-bounded under semantics-preserving adversarial inputs?
  shared:
      - o600: How tight can certified bounds on the deviation between a network and its extracted or substituted surrogate be made, so that they are non-vacuous for real language models?
  other:
      - o394: How can the individual components of a model and its replacement networks be aligned automatically while obtaining tight difference sets without sacrificing model capabilities?
      - o601: How can claims that a circuit, or an edited version of it, captures a network's behaviour be checked with explicit guarantees against the original model?
  second answer found 4 approach(es) vs 4

## o263 (labelled rivals; has an answer key)
At what input granularity (token, sentence, reasoning step) should sparse dictionary latents be defined so they capture the network's real units of computation rather than only single-token activations?

### place (claude-sonnet-5-5)
  Choice: How to give sparse dictionary latents a granularity beyond single tokens (approaches)
  • a1 Fixed coarser units: Define latents over a fixed larger unit such as a reasoning step, text chunk or conversation turn, using averaged or span-level activations.
      - o633: What evidence shows that sparse dictionary latents defined over coarser units (reasoning steps, chunks, turns) carry information that token-level latents miss, across prediction, persistence, explanation and steering?
      - o356: How does the concentration of information at specific tokens, such as sentence-final periods or last tokens of entity names, interact with averaging activations over a span?
  • a3 Learned feature timescales: Let each feature learn its own persistence over time, giving a spectrum of fast and slow features instead of a preset unit.
      - c1538: Can a sparse autoencoder with a learned per-feature persistence coefficient learn a spectrum of feature timescales while keeping reconstruction quality competitive with standard and temporal sparse autoencoders?
      - c1540: Are fast-timescale and slow-timescale sparse autoencoder features differently interpretable, and do slow-feature states encode the subject of the text without labels?
      - o413: Do temporal-structure sparse autoencoders capture discourse-relevant distinctions, such as entity and state tracking, beyond what lexical persistence explains?
  • a2 One dictionary, nested granularities: Train a single autoencoder with a nested loss that learns turn-averaged and per-token features together.
      - c1487: Can a single SAE jointly learn turn-averaged and per-token features using a nested loss, while keeping per-token reconstruction close to a standard per-token SAE?
  second answer found 3 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: How to set the span of input that sparse latents cover (approaches)
  • a1 Fixed coarser units: Train the dictionary on activations pooled over a chosen unit such as a reasoning step, text chunk or conversation turn.
      - o633: What evidence shows that sparse dictionary latents defined over coarser units (reasoning steps, chunks, turns) carry information that token-level latents miss, across prediction, persistence, explanation and steering?
  • a3 Learned feature timescales: Let each feature learn its own persistence over tokens, giving a spectrum of fast and slow features.
      - c1538: Can a sparse autoencoder with a learned per-feature persistence coefficient learn a spectrum of feature timescales while keeping reconstruction quality competitive with standard and temporal sparse autoencoders?
      - c1540: Are fast-timescale and slow-timescale sparse autoencoder features differently interpretable, and do slow-feature states encode the subject of the text without labels?
      - o413: Do temporal-structure sparse autoencoders capture discourse-relevant distinctions, such as entity and state tracking, beyond what lexical persistence explains?
  • a2 Nested multi-granularity dictionary: Learn turn-averaged and per-token features together in one dictionary through a nested loss.
      - c1487: Can a single SAE jointly learn turn-averaged and per-token features using a nested loss, while keeping per-token reconstruction close to a standard per-token SAE?
  shared:
      - o356: How does the concentration of information at specific tokens, such as sentence-final periods or last tokens of entity names, interact with averaging activations over a span?
  second answer found 3 approach(es) vs 3

## o332 (labelled rivals; has an answer key)
Would sparse autoencoders with lattice- or graph-structured organization represent human concept hierarchies better than flat dictionaries?

### place (claude-sonnet-5-5)
  Choice: How to build hierarchical structure into a sparse autoencoder's dictionary (approaches)
  • a1 Cascaded two-level SAE: Train a second SAE on the first SAE's decoder weights so that higher-level concepts group the lower-level ones.
      - c1429: Does a cascaded sparse autoencoder, with a second SAE trained on the first SAE's decoder weights, yield more coherent hierarchical visual concepts in multimodal LLMs than other SAE baselines?
  • a2 Stacked SAEs with taxonomy loss: Stack several SAEs and train them with a taxonomic alignment loss so that concepts and their hypernyms can be read out.
      - c1936: Does a stack of sparse autoencoders trained with a taxonomic alignment loss read out concepts and their hypernyms more accurately than flat or unsupervised baselines, including for abstract concepts not queried in training?
  • a3 Tree-structured SAE (Haar loss): Organize the atoms in a tree and train with the Haar loss so that neighbouring atoms are semantically aligned.
      - c2085: Does training with the Haar loss add semantic alignment of atom neighbourhoods beyond post-hoc reordering of a flat SAE into correlation clusters?
  second answer found 3 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: How to give a sparse autoencoder's dictionary a hierarchical structure (approaches)
  • a1 Cascaded two-level SAE: Train a second sparse autoencoder on the first one's decoder weights so that higher-level concepts group lower-level ones.
      - c1429: Does a cascaded sparse autoencoder, with a second SAE trained on the first SAE's decoder weights, yield more coherent hierarchical visual concepts in multimodal LLMs than other SAE baselines?
  • a4 Post-hoc clustering of flat SAE: Train an ordinary flat SAE, then reorder its atoms into correlation clusters after training.
      - c2085: Does training with the Haar loss add semantic alignment of atom neighbourhoods beyond post-hoc reordering of a flat SAE into correlation clusters?
  • a2 Taxonomy-aligned SAE stack: Train a stack of sparse autoencoders with a taxonomic alignment loss so that levels match concepts and their hypernyms.
      - c1936: Does a stack of sparse autoencoders trained with a taxonomic alignment loss read out concepts and their hypernyms more accurately than flat or unsupervised baselines, including for abstract concepts not queried in training?
  • a3 Tree-structured SAE with Haar loss: Train the dictionary with a Haar loss so that its atoms are arranged in a tree of related neighbourhoods.
      - c2085: Does training with the Haar loss add semantic alignment of atom neighbourhoods beyond post-hoc reordering of a flat SAE into correlation clusters?
  second answer found 4 approach(es) vs 4

## o1121 (labelled rivals; has an answer key)
How do nonlinear encoders and decoders for sparse dictionary learning compare in reconstruction, interpretability and recovery of nonlinear concepts?

### place (claude-sonnet-5-5)
  Choice: Which part of a sparse autoencoder to make nonlinear to go beyond the standard linear one (approaches)
  • a2 Low-rank polynomial decoder: Keep a linear encoder and reconstruct with a low-rank polynomial decoder that captures interactions between features.
      - c861: Does a sparse autoencoder with a low-rank polynomial decoder and linear encoder improve sparse probing and class separation over standard SAEs at comparable reconstruction error, across language models and sparsifiers?
      - c862: Do low-rank factorization and orthonormality constraints on the shared projection each contribute to a polynomial sparse autoencoder decoder's parameter efficiency and probing performance on GPT-2 Small?
      - c863: Do polynomial-decoder sparse autoencoders keep an advantage in probing F1 at lower sparsity, and do they concentrate semantic signal into fewer active features than standard SAEs?
  • a1 Nonlinear encoder: Replace the linear-plus-ReLU encoder with a distance-based projection or learnable per-feature spline activations.
      - c131: Can a sparse autoencoder with a distance-based encoder and sparsemax projection recover nonlinearly separable and heterogeneous-dimension concepts better than ReLU, JumpReLU and TopK SAEs?
      - c1228: Does a sparse autoencoder with learnable per-feature B-spline activations learn a larger, less redundant feature dictionary than a ReLU sparse autoencoder on a transformer weather model's residual stream?
  • a3 Bilinear composite latents: Use bilinear autoencoders whose latents are low-rank quadratic composites instead of rank-1 atomic directions.
      - c1168: Do composite (low-rank quadratic) latents in bilinear autoencoders reconstruct language model activations better than rank-1 atomic latents?
  • a4 Joint feature-integration component: Add a jointly trained nonlinear component to a TopK sparse autoencoder that integrates features during reconstruction.
      - c453: Does adding a jointly trained nonlinear feature-integration component to a TopK sparse autoencoder reduce reconstruction error and KL divergence errors in OpenLLaMA-3B layer-16 activations?
  second answer found 5 approach(es) vs 4

### judge (claude-opus-5-5)
  Choice: How to add nonlinearity to a sparse dictionary learner (approaches)
  • a3 Low-rank polynomial decoder: Keep a linear encoder but decode with a low-rank polynomial so that features can interact.
      - c861: Does a sparse autoencoder with a low-rank polynomial decoder and linear encoder improve sparse probing and class separation over standard SAEs at comparable reconstruction error, across language models and sparsifiers?
      - c862: Do low-rank factorization and orthonormality constraints on the shared projection each contribute to a polynomial sparse autoencoder decoder's parameter efficiency and probing performance on GPT-2 Small?
      - c863: Do polynomial-decoder sparse autoencoders keep an advantage in probing F1 at lower sparsity, and do they concentrate semantic signal into fewer active features than standard SAEs?
  • a4 Bilinear composite latents: Use bilinear autoencoders whose latents are low-rank quadratic composites rather than rank-1 atoms.
      - c1168: Do composite (low-rank quadratic) latents in bilinear autoencoders reconstruct language model activations better than rank-1 atomic latents?
  • a1 Distance-based sparsemax encoder: Encode by distance to dictionary atoms with a sparsemax projection to capture non-linearly-separable concepts.
      - c131: Can a sparse autoencoder with a distance-based encoder and sparsemax projection recover nonlinearly separable and heterogeneous-dimension concepts better than ReLU, JumpReLU and TopK SAEs?
  • a2 Learnable B-spline activations: Replace the fixed ReLU with a learnable B-spline activation function for each feature.
      - c1228: Does a sparse autoencoder with learnable per-feature B-spline activations learn a larger, less redundant feature dictionary than a ReLU sparse autoencoder on a transformer weather model's residual stream?
  • a5 Nonlinear feature integration: Add a jointly trained nonlinear component to a TopK autoencoder that integrates features during reconstruction.
      - c453: Does adding a jointly trained nonlinear feature-integration component to a TopK sparse autoencoder reduce reconstruction error and KL divergence errors in OpenLLaMA-3B layer-16 activations?
  second answer found 5 approach(es) vs 5

## o569 (labelled none; has an answer key)
How can the units recovered by decomposition methods such as sparse autoencoders be explained and evaluated against a notion of feature, including when they split, absorb or fail to align with concepts?

### place (claude-sonnet-5-5)
  No rivals: Each child covers a different side of the goal (a theoretical model of splitting, a test of a formal unit definition on real models, geometric conditions for concept alignment, and an empirical study of alignment), so fully answering one still leaves the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each question covers a different necessary side of the same aim: a data-geometry account of splitting, testing a formal unit definition on real models, exact geometric conditions for neurons to capture a concept, and how alignment varies empirically. Fully answering one still leaves the others needed.
  second answer also found no rivals

## o599 (labelled rivals)
How can the interpretability of vision foundation models be improved, through training objectives or by understanding what makes some architectures more interpretable, without reducing downstream capability?

### place (claude-sonnet-5-5)
  Choice: How to make vision foundation models more interpretable without losing downstream capability (approaches)
  • a1 Local feature activation objectives: Train with objectives that make features activate locally, aiming to close the interpretability gap while keeping downstream performance.
      - o310: Can training objectives that promote local feature activations close the interpretability gap in vision foundation models without reducing downstream capability?
  • a3 Robust versus non-robust feature trade-off: Use adversarial robustness to trade off robust and non-robust features, reducing feature entanglement while retaining critical representations.
      - o377: Can the trade-off between robust and non-robust features be used to reduce polysemanticity in a controlled way without losing critical representations?
  • a4 Choosing inherently interpretable architectures: Explain why some architectures are inherently more interpretable by comparing a wider range of them, so that design choices can guide interpretability.
      - o385: Why are certain vision architectures inherently more interpretable than others, across a wider range of architectures?
  • a2 Human odd-one-out training signals: Build training signals from human odd-one-out similarity judgments so that model features better match human notions of similarity.
      - o311: Can training signals built from human odd-one-out similarity judgments improve the interpretability of vision model features?
  second answer found 4 approach(es) vs 4

### judge (claude-opus-5-5)
  Choice: Which training signal to use to make vision model features more interpretable (approaches)
  • a3 Adversarial robustness training: Use the trade-off between robust and non-robust features to reduce polysemanticity in a controlled way.
      - o377: Can the trade-off between robust and non-robust features be used to reduce polysemanticity in a controlled way without losing critical representations?
  • a1 Local-activation objectives: Add training losses, such as topographic weight smoothness, that push units toward spatially local, clustered activations.
      - o310: Can training objectives that promote local feature activations close the interpretability gap in vision foundation models without reducing downstream capability?
  • a2 Human similarity judgments: Build training signals from human odd-one-out similarity judgments so features align with human perception.
      - o311: Can training signals built from human odd-one-out similarity judgments improve the interpretability of vision model features?
  other:
      - o385: Why are certain vision architectures inherently more interpretable than others, across a wider range of architectures?
  second answer found 3 approach(es) vs 3

## o598 (labelled rivals)
How do unsupervised linear and clustering decompositions compare with sparse autoencoders in construction cost, reconstruction fidelity and the information they preserve?

### place (claude-sonnet-5-5)
  Choice: Which unsupervised decomposition to use in place of sparse autoencoders (approaches)
  • a3 Sparse invertible rotation: Rotate embeddings with an invertible, dimension-preserving transformation and keep only the top-k coordinates, including more flexible maps.
      - c1255: Can an invertible, dimension-preserving orthogonal transformation with a top-k sparsity bottleneck match sparse autoencoders' reconstruction–sparsity trade-off on CLIP ViT-L/14 image embeddings?
      - c1257: Can sparse, rotated visual embeddings be decoded by a text decoder into natural-language captions that still describe the image, unlike sparsifying in the original basis?
      - o313: Would more flexible invertible linear mappings or nonlinear architectures such as normalizing flows give more expressive disentanglement of embeddings than orthogonal transformations?
  • a2 GPU-parallel FastICA: Fit independent component analysis to residual-stream activations with parallel FastICA and non-Gaussianity-based convergence monitoring.
      - c1393: Can ICA be fitted to LLM residual-stream activations efficiently, with less memory than matched SAEs, using GPU-parallel FastICA and convergence monitoring based on non-Gaussianity?
  • a1 Leader clustering partition: Partition model activations into units by leader clustering, then test concept detection and retained predictive information.
      - c1219: Can an unsupervised partition of LLM activations built by leader clustering match SAEs and supervised probes at concept detection and at retaining predictive information, at far lower construction cost?
  second answer found 4 approach(es) vs 3

### judge (claude-opus-5-5)
  Choice: Which unsupervised decomposition to use in place of sparse autoencoders (approaches)
  • a2 Sparse orthogonal rotation: Rotate embeddings with an invertible, dimension-preserving orthogonal map, then apply a top-k sparsity bottleneck.
      - c1255: Can an invertible, dimension-preserving orthogonal transformation with a top-k sparsity bottleneck match sparse autoencoders' reconstruction–sparsity trade-off on CLIP ViT-L/14 image embeddings?
      - c1257: Can sparse, rotated visual embeddings be decoded by a text decoder into natural-language captions that still describe the image, unlike sparsifying in the original basis?
      - o313: Would more flexible invertible linear mappings or nonlinear architectures such as normalizing flows give more expressive disentanglement of embeddings than orthogonal transformations?
  • a4 Flexible invertible maps or flows: Replace orthogonal transformations with more flexible invertible linear maps or normalizing flows to disentangle embeddings.
      - o313: Would more flexible invertible linear mappings or nonlinear architectures such as normalizing flows give more expressive disentanglement of embeddings than orthogonal transformations?
  • a3 Independent component analysis: Fit ICA to residual-stream activations with GPU-parallel FastICA, monitoring convergence by non-Gaussianity.
      - c1393: Can ICA be fitted to LLM residual-stream activations efficiently, with less memory than matched SAEs, using GPU-parallel FastICA and convergence monitoring based on non-Gaussianity?
  • a1 Leader clustering partition: Partition LLM activations into units with leader clustering and use the clusters as concept units.
      - c1219: Can an unsupervised partition of LLM activations built by leader clustering match SAEs and supervised probes at concept detection and at retaining predictive information, at far lower construction cost?
  second answer found 4 approach(es) vs 4

## o568 (labelled none)
How well do the concepts represented by sparse dictionary latents persist under natural, meaning-preserving changes to the input, such as synonym substitution, added modifiers or paraphrase?

### place (claude-sonnet-5-5)
  No rivals: The children cover different perturbation types (synonym swap, added modifiers, paraphrase) and follow-up questions on interpretation and source of the shift; each adds to the answer on persistence and none replaces another.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The questions apply one method, perturbing the input and measuring latent overlap, to different kinds of change, and add interpretation and attribution of the loss; each is a needed part, not a rival route.
  second answer also found no rivals

## o204 (labelled none)
Are features learned by transcoders faithful to the original feed-forward module, or are they invented by the proxy module?

### place (claude-sonnet-5-5)
  No rivals: Each child covers a different necessary part of the faithfulness question (how common neuron-aligned features are, whether they carry the MLP's computation, whether known behaviors map to neurons, and where the other features come from), so answering one fully still leaves the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: Each question covers a different necessary part of judging faithfulness: how common neuron-aligned features are, whether they match the module's computation and recur across seeds, whether known behaviors map to neurons, and where the remaining features come from. Answering one fully still leaves the others needed.
  second answer also found no rivals

## o228 (labelled none)
How independently do the concepts represented by sparse dictionary latents behave, so that intervening on one concept leaves other concepts unchanged?

### place (claude-sonnet-5-5)
  No rivals: The children cover different sides of the goal: single-latent selectivity, theoretical accounts of spillover, composition of several interventions, independence measures, training methods and co-occurrence effects. Answering one fully would still leave the others needed.
  second answer also found no rivals

### judge (claude-opus-5-5)
  No rivals: The questions cover different necessary sides of latent independence: definition, single-feature selectivity, composing several interventions, measures, causes of spillover, and fixes.
  second answer also found no rivals

## o294 (labelled unclear)
Can featurization methods be developed that treat geometric objects such as manifolds, rather than individual directions, as the basic unit of representation?

### place (claude-sonnet-5-5)
  No rivals: The four children cover different sides of the goal: a simplex-structure test in language-model latents, an orbit method for audio, and two theory results on conditioning and uniqueness. Each would still leave the others needed, so none is a rival route to the same end.
  second answer also found no rivals

### judge (claude-opus-5-5)
  Choice: How to extract geometric units from sparse autoencoder features (approaches)
  • a1 Simplex search in latent clusters: Search clusters of trained SAE latents for simplex-shaped subspaces and read features as barycentric coordinates.
      - c1040: Do sparse autoencoder latent clusters in Gemma-2-9B (layer 20) contain simplex-structured subspaces whose barycentric coordinates predict next-token behavior better than any single latent, beyond null clusters?
  • a2 Symmetry-aligned SAE orbits: Align SAEs trained on transformed views of the input so that features emerge as ordered orbits such as rings and chains.
      - c1792: Can aligning sparse autoencoders trained on pitch-shifted views of audio recover ordered feature orbits for chords, keys and melodic patterns in music foundation model representations?
  shared:
      - c2247: Can treating features as nonlinear manifolds, rather than their linear spans, make decompositions of superposed features substantially better conditioned?
      - c2248: Is the decomposition of data into contributions from a dictionary of generically embedded smooth manifolds unique, with the active blocks determined by the data?
  second answer found 3 approach(es) vs 2
