# Reasons shown to readers

576 reason(s): 279 group, 297 move.

## (c15) Does replacing a general sparse autoencoder with a subdomain-specialized one improve removal of spurious gender information from a Bias in Bios profession classifier using feature circuit editing?
- kind: move
- shown to readers: Comparing a specialized dictionary with a general one shows how training data decides which concepts get latents, which fits here better than the broader question on reducing data dependence.
- raw reason: c15 compares a subdomain-specialised dictionary with a general one, so it bears directly on how the training-data distribution decides which concepts get latents; that fits o561 clearly better than o12's broad aim, whose second clause is about making dictionaries less data-dependent.

## (c82) Do sparse autoencoders trained on embedding shifts recover ground-truth concepts more faithfully than standard sparse autoencoder variants on language datasets with known concept labels?
- kind: move
- shown to readers: Comparing how well shift-based and standard SAEs recover labeled concepts, against a supervised probe too, is a concept-detection test, so it fits here better than under general downstream uses.
- raw reason: Comparing how faithfully shift-based and standard SAEs recover labeled concepts, including against a supervised linear probe, is a concept-detection comparison that belongs under the detection-specific goal rather than the broad downstream-uses goal.

## (c104) Does the average cross-modal feature similarity of a multimodal LLM's sparse autoencoder features correlate with the model's multimodal benchmark performance after alignment training?
- kind: move
- shown to readers: Linking cross-modal SAE feature similarity to multimodal benchmark scores supports data selection in vision-language models, so it fits here better than among general downstream uses.
- raw reason: The correlation between cross-modal SAE feature similarity and multimodal benchmark performance supports the data-selection use already filed under o1093 (c102, c106), so the vision-language child is clearly a better home than the general o33.

## (c105) Can sparse autoencoder feature activation counts and cross-modal scores identify the key image patches for classification in a multimodal LLM on ImageNet?
- kind: move
- shown to readers: Using SAE activation counts to pick key image patches is a vision-language application, so it sits better beside the other multimodal uses than among general downstream uses.
- raw reason: Using SAE activation counts to select key image patches in a multimodal LLM is a vision-language downstream use, and it sits better beside the other multimodal applications in o1093 than in the general parent.

## (c107) Do probes trained on sparse autoencoder latents outperform standard activation probes on LLM hidden states under data scarcity, class imbalance, label noise and covariate shift?
- kind: move
- shown to readers: Measuring how SAE-latent probes fare under covariate shift, where baselines outperformed them, partly answers how classifiers on SAE features behave under domain shift.
- raw reason: The candidate directly measures how SAE-latent probes perform under covariate shift (baselines outperformed them), which partially answers the raised question about classifier behavior under domain shift.

## (c112) Can the Jacobian between sparse input and output autoencoder latents of a transformer MLP be computed efficiently enough to train at LLM scale?
- kind: move
- shown to readers: Training cost is a practical condition for making the Jacobian-sparse SAE approach work, so this question belongs with the other Jacobian-sparsity questions from the same work.
- raw reason: Training cost is a practical condition on the Jacobian-sparse SAE route, so c112 belongs with its same-paper siblings c111 and c115 under the Jacobian-specific goal rather than under the broad mechanism-decomposition goal o11, and the move keeps the branch within max_depth and the fan-out band.

## (c113) Is Jacobian sparsity between input and output SAE latents of an MLP greater in pre-trained transformers than in randomly re-initialized ones?
- kind: move
- shown to readers: Comparing trained and randomly re-initialized transformers tests whether sparse Jacobians reflect learned computation, which suits this Jacobian question better than the broad mechanism one.
- raw reason: The trained-versus-random comparison bears on whether the sparse Jacobian reflects learned computation, which is the goal note's open aspect of whether Jacobians capture the structure that matters (o55), so o1043 is clearly a better home than o11.

## (c114) Is the MLP, rewritten in the sparse SAE basis, approximately linear, so that Jacobian elements indicate computational dependence between input and output latents?
- kind: move
- shown to readers: Approximate linearity in the SAE basis justifies reading Jacobian elements as computational dependencies, so it supports the Jacobian-sparse approach and sits with those questions.
- raw reason: Approximate linearity in the SAE basis justifies reading Jacobian elements as computational dependencies, which directly supports the Jacobian-sparse route, so the result fits beside c111 and c115 and next to o55 better than under the general goal o11.

## (c116) Do sparse autoencoder features for answerability, selected on one question-answering dataset, generalize out of distribution as well as a residual stream linear probe in instruction-tuned Gemma 2?
- kind: move
- shown to readers: It reports how answerability classifiers on SAE features transfer across datasets, from near random to better than a probe, a concrete partial answer on behavior under distribution shift.
- raw reason: The candidate reports how binary answerability classifiers built on SAE features transfer across datasets, ranging from near random to better than a probe, which is a concrete partial answer about behavior under distribution shift.

## (c117) Does the standard procedure of selecting top sparse autoencoder features by in-domain accuracy fail to find generalizing answerability features, and does combining several features fix this, in Gemma 2?
- kind: move
- shown to readers: It shows that SAE features picked in-domain, even combined up to five, do not improve out-of-distribution performance, which bears directly on classifier behavior under dataset shift.
- raw reason: The answer shows that SAE features selected in domain, and combinations of up to five of them, do not improve out-of-distribution performance, which bears directly on how SAE-feature classifiers behave under dataset shift.

## (c151) Under a discrete latent-concept generative model with possibly non-invertible latent-to-text mapping, are next-token-prediction representations approximately a linear transformation of the log posterior over concepts?
- kind: move
- shown to readers: It proves next-token representations are a linear map of the log posterior under a discrete latent-concept model, a direct partial answer on linear identifiability with discrete structure.
- raw reason: The candidate proves next-token representations are linearly identified (as a linear map of the log posterior) under a discrete latent-concept model, a direct partial answer on whether linear identifiability extends to discrete latent structure.

## (c163) Do circuits found with sparse autoencoder features overlap more with edge attribution patching circuits than random circuits do, in text-to-SQL models?
- kind: move
- shown to readers: Measuring how much SAE-feature circuits overlap with edge attribution patching circuits, against a random baseline, is a causal measure of whether features matter computationally.
- raw reason: Measuring how much SAE-feature circuits overlap with edge attribution patching circuits, against a random baseline, is a causal-structure measure of whether the features matter computationally, so it partially answers the raised question.

## (c164) Does zero-ablation or mean-ablation yield circuits that recover task performance better than random circuits of the same size in text-to-SQL models?
- kind: move
- shown to readers: Comparing zero- and mean-ablation circuits against random ones bears directly on how ablation choice affects circuit faithfulness, and not on extending dictionary learning across components.
- raw reason: The question compares zero- and mean-ablation circuits against random baselines, which bears directly on how ablation choice affects circuit faithfulness (o635, where sibling o941 already names text-to-SQL), whereas it has no real bearing on extending sparse dictionary learning across components (o10), so o635 is clearly the better home and stays within the fan-out band.

## (c171) Does training nested dictionaries with multiple reconstruction objectives (a Matryoshka sparse autoencoder) reduce feature absorption, splitting and composition compared to standard SAEs?
- kind: move
- shown to readers: Matryoshka nested-dictionary training is a hierarchical approach that sharply lowered measured absorption (0.05 vs 0.49), a direct partial answer on mitigating feature absorption.
- raw reason: Matryoshka nested-dictionary training is a hierarchical approach that sharply lowered measured absorption (0.05 vs 0.49), giving a direct partial answer to the raised question.

## (c174) As SAE dictionary size increases from 4k to 65k latents, do Matryoshka SAEs maintain downstream performance where other architectures degrade?
- kind: move
- shown to readers: It tests whether a nested Matryoshka objective holds up as dictionaries grow from 4k to 65k latents, speaking directly to nested objectives that capture features at several granularities.
- raw reason: c174 tests whether a nested Matryoshka objective holds up as dictionaries grow from 4k to 65k latents, which directly answers part of o615's goal on nested objectives across granularities; it is a better home than the broad parent o8 and gives a dictionary-size counterpart to c374's sparsity-level result, which feeds o877, while leaving o615 within the fan-out band at depth 5.

## (c182) Can decomposing the gradient of the loss between paired outputs recover known sparsely active subnetworks in toy neural networks, including ones with superposed features, superposed circuits and higher-rank circuits?
- kind: move
- shown to readers: Recovering intended subnetworks in toy models, including higher-rank circuits, is partial evidence that parameter decomposition finds multidimensional mechanisms, though not what activates them.
- raw reason: Recovering intended subnetworks in toy models that include higher-rank circuits is genuine partial evidence that parameter decomposition can identify multidimensional mechanisms, even though it does not address the activating features.

## (c184) Can decomposing gradients of the loss in parameter space yield human-interpretable subnetworks in real pretrained models, such as a small transformer language model's attention block and a small convolutional image classifier?
- kind: move
- shown to readers: Running gradient-based decomposition on a real attention block and a small CNN partly shows it can reach non-toy models, while high reconstruction error shows how far it falls short.
- raw reason: Running a gradient-based decomposition on a real pretrained attention block and a small CNN partly answers whether decomposition can reach non-toy models, and the high reconstruction error shows how far it still falls short.

## (o76) Why do highly monosemantic sparse autoencoder neurons sometimes produce imprecise steering effects in multimodal LLMs, such as a golden retriever neuron triggering any dog-related output?
- kind: move
- shown to readers: Imprecise steering by highly monosemantic latents speaks directly to how precise and selective latent-based edits are, so it fits under steering comparisons.
- raw reason: Imprecise steering by monosemantic latents speaks directly to o463's aspect on the precision and selectivity of latent-based edits, making o463 the better home.

## (c239) Does sparse autoencoder feature quality improve with more latents under metrics of downstream loss, recovery of known features, explainability and sparsity of ablation effects?
- kind: move
- shown to readers: Probe-based recovery of known features improves with latent count but breaks near the model dimension, partly showing how a supervised-concept metric depends on SAE scale.
- raw reason: The candidate reports that probe-based recovery of known features improves with latent count but breaks near the model dimension, which partly answers how a supervised-concept metric depends on SAE scale.

## (c246) Does routing inputs among smaller expert sparse autoencoders improve the reconstruction-versus-sparsity tradeoff at fixed training compute, relative to ReLU, Gated and TopK SAEs, on GPT-2 small residual activations?
- kind: move
- shown to readers: Routing inputs among smaller expert autoencoders matches TopK reconstruction with about an order of magnitude less compute, partly showing that mixture-of-experts can cut SAE training cost.
- raw reason: Switch SAEs combine mixture-of-experts routing with SAEs and match TopK reconstruction with about an order of magnitude less compute, which directly and partially answers whether MoE can cut SAE training cost.

## (c267) Does minimizing cross-entropy in supervised classification identify ground-truth latent factors up to a linear transformation, under a data generating process with von Mises-Fisher clusters and an injective generator?
- kind: move
- shown to readers: Latents drawn from hyperspherical von Mises-Fisher clusters are proven recoverable up to a linear transformation, which bears directly on identifiability for non-Euclidean latent geometry.
- raw reason: The candidate proves linear identifiability of latents drawn from von Mises-Fisher (hyperspherical) clusters, which bears directly on whether identifiability extends to non-Euclidean latent geometry.

## (c268) Does parametric instance discrimination (instance-label cross-entropy with a linear head) identify latent variables and cluster vectors under a cluster-centric von Mises-Fisher data generating process?
- kind: move
- shown to readers: Under a hyperspherical von Mises-Fisher cluster process, instance discrimination is proven to identify latents and cluster vectors, a partial answer for non-Euclidean, clustered latents.
- raw reason: The candidate proves linear or orthogonal identifiability of latents and cluster vectors under a hyperspherical von Mises-Fisher cluster process, a genuine partial answer for non-Euclidean, cluster-structured latents.

## (o109) What happens during the early training period (within the first 10-20 billion tokens) in which highly non-Gaussian neurons emerge?
- kind: move
- shown to readers: The early-training emergence of highly non-Gaussian neurons bears directly on when and why a privileged neuron basis arises, so it fits with explanations of neuron-aligned structure.
- raw reason: The emergence of highly non-Gaussian neurons early in training bears directly on when and why a privileged neuron basis arises, so it belongs under o577 rather than under o2's broad question about which architectural components can serve as units of decomposition, and the move keeps the branch well within max_depth.

## (c338) Can KSVD dictionary learning be scaled to millions of samples and thousands of dimensions through parallel matching pursuit, batched dictionary updates and data batching?
- kind: move
- shown to readers: Scaling KSVD with matching-pursuit inference to millions of embeddings shows a non-amortised method can work at scale, though its dictionary size is far below tens of millions.
- raw reason: Showing that a non-amortised sparse coding algorithm (KSVD with matching-pursuit inference) can be made fast enough for millions of LLM embeddings gives a partial answer on which non-SAE algorithms are practical at scale, even though its dictionary size falls far short of tens of millions.

## (c361) Does a Kronecker-factorized, AND-like sparse autoencoder encoder reduce feature absorption relative to TopK and Matryoshka sparse autoencoders on Gemma-2-2B?
- kind: move
- shown to readers: A factorized, AND-like encoder tended to lower feature absorption relative to TopK and Matryoshka, suggesting that architectural changes can mitigate absorption.
- raw reason: A factorized AND-like encoder tended to lower absorption relative to TopK and Matryoshka, which is a partial answer that architectural changes mitigate absorption.

## (c378) Can conditionally activating low-level sparse autoencoders only for active high-level features scale dictionary size with little added compute?
- kind: move
- shown to readers: Activating low-level autoencoders only for active high-level features keeps forward-pass cost near that of the top-level one, partly showing hierarchical structures can cut inference cost.
- raw reason: The hierarchical SAE is a hierarchical expert structure, and its cost analysis directly shows that conditional activation keeps forward-pass cost near the top-level SAE, which partly answers whether such structures reduce inference cost.

## (c392) Does a variance-gated variational autoencoder estimate individual manifold dimensions and reach sparser latents at matched reconstruction error than sparse autoencoders and variational autoencoders on synthetic, image, language model activation and text embedding data?
- kind: move
- shown to readers: A variance-gated VAE is a probabilistic objective with no sparsity penalty, and it adds empirical evidence alongside the theoretical result on recovering per-manifold dimensions.
- raw reason: A variance-gated VAE is a probabilistic objective with no sparsity penalty rather than an iterative or sparse-coding encoder, so it clearly fits o618 better, where it adds empirical evidence beside the theoretical result c390 without breaching the fan-out band or max depth.

## (c413) Can a sparse autoencoder trained with bias adaptation provably recover all ground-truth monosemantic features when data are sparse nonnegative mixtures of incoherent features with Gaussian feature vectors?
- kind: move
- shown to readers: A provable guarantee that a trained SAE recovers all ground-truth features partly answers the need for stronger guarantees, though its data assumptions are stylized, not realistic.
- raw reason: It gives a provable guarantee that a trained SAE recovers all ground-truth features, which partially answers the raised question even though its data assumptions are stylized rather than realistic.

## (c416) Are features learned by grouped bias adaptation sparse autoencoders more consistent across random seeds than those learned by TopK or L1 sparse autoencoders on an LLM?
- kind: move
- shown to readers: Grouped bias adaptation is an adaptive sparsity mechanism that gave more consistent features than TopK, partly showing adaptive sparsity can deliver consistency, though only one layer was tested.
- raw reason: Grouped bias adaptation is an adaptive sparsity mechanism, and the finding that it gives more consistent features than TopK (and beats L1 on top-activating neurons) partially answers whether adaptive sparsity can deliver consistency, even though only one layer was tested.

## (c427) Does weighting the SAE reconstruction loss toward more monosemantic dimensions improve ground truth feature reconstruction and monosemanticity of SAE latents, in synthetic data, Pythia-160M and ResNet-18?
- kind: move
- shown to readers: Reweighting reconstruction loss toward monosemantic dimensions replaces plain Euclidean error and measurably raised auto-interpretability on Pythia-160M, partly answering the question.
- raw reason: Reweighting the reconstruction loss toward monosemantic dimensions replaces plain Euclidean error, and it measurably raised auto-interpretability on Pythia-160M, so it is a direct partial answer to the raised question.

## (c453) Does adding a jointly trained nonlinear feature-integration component to a TopK sparse autoencoder reduce reconstruction error and KL divergence errors in OpenLLaMA-3B layer-16 activations?
- kind: move
- shown to readers: Comparing a TopK SAE with a nonlinear component against a linear one on reconstruction and KL error adds another nonlinear design beside the bilinear autoencoder latents.
- raw reason: A head-to-head reconstruction and KL comparison of a nonlinear-augmented TopK SAE against a linear one belongs with the other nonlinear decoder designs under o1121, sitting beside c1168, and it adds a further design to the shared-activation comparison gap o666.

## (c457) Can any neural network be shown to be a distributed causal abstraction of any algorithm when alignment maps are unrestricted, under assumptions such as input-injectivity and output-surjectivity?
- kind: move
- shown to readers: Proving that unrestricted distributed causal abstraction holds for any algorithm shows a form of underdetermination, a partial negative answer on whether mechanistic explanations are identifiable.
- raw reason: Proving that unrestricted distributed causal abstraction holds for any algorithm directly shows a form of underdetermination, a partial negative answer to whether mechanistic explanations are identifiable.

## (c458) Do more complex, non-linear alignment maps reach high interchange-intervention accuracy on randomly initialised or task-incapable networks, and do they erase layer-wise patterns found with linear maps?
- kind: move
- shown to readers: High interchange-intervention accuracy even on random or task-incapable networks shows the criterion cannot single out one explanation unless the alignment map is constrained.
- raw reason: High interchange-intervention accuracy even on random or task-incapable networks shows the causal-abstraction criterion cannot single out one explanation unless the alignment map is constrained, which partly answers whether such criteria restore uniqueness.

## (c479) Do sparse autoencoder features in Gemma-2-2B and Gemma-2-9B residual streams show aligned representations, and at which layers is similarity highest?
- kind: move
- shown to readers: Layer-by-layer alignment of SAE features across two models of one family peaks in middle layers, partly showing how transferability varies with layer, though without an explicit stitch.
- raw reason: The candidate measures, layer by layer, how well SAE features align across two models of one family, finding a peak in middle layers and drops at the edges; this is a genuine partial answer to how cross-model feature transferability varies with layer, even though it uses similarity metrics rather than an explicit stitch.

## (c486) To what extent do SAE features of visual, textual and multimodal transformer encoders overlap across modalities, and in which layers, for base and large model sizes?
- kind: move
- shown to readers: SAE features are shared heavily within a modality but little across modalities, partly showing how universal features are across models, though MLP layers are not isolated.
- raw reason: The candidate quantifies SAE feature overlap between different transformer models, finding high sharing within a modality and low sharing across modalities, which partially answers how universal SAE features are across models even though it does not isolate MLP layers.

## (c511) Can linear maps between residual stream states at different layers, evaluated through downstream SAE feature directions, distinguish linearly transported features from features synthesised by nonlinear computation?
- kind: move
- shown to readers: Rank-constrained linear maps to downstream SAE activations go beyond one-to-one matching by separating linearly transported features from ones synthesised by nonlinear computation.
- raw reason: Rank-constrained linear maps from upstream residuals to downstream SAE activations are a method beyond one-to-one matching that tracks features lacking a direct match, separating transported features from nonlinearly synthesised ones.

## (c520) Does restricting BatchTopK's candidate features by batch-level scores (L2 norm, squared L2, entropy) improve probing, feature absorption and feature density versus BatchTopK in a sparse autoencoder on Pythia-160M layer 6?
- kind: move
- shown to readers: Restricting BatchTopK candidates by batch-level scores measurably improved feature absorption at a reconstruction cost, bearing on whether absorption can be mitigated.
- raw reason: Restricting BatchTopK candidates by batch-level scores measurably improved absorption at a reconstruction cost, which bears on whether absorption can be mitigated.

## (c530) Can superposition in GNN latent spaces be quantified in a basis-invariant way using class-conditional centroids or linear-probe directions with effective-rank and Welch-normalized overlap measures?
- kind: move
- shown to readers: A basis-invariant measure of superposition built from centroids or probe directions needs no ground-truth features and no SAE, so it directly answers how to measure superposition.
- raw reason: A basis-invariant, ground-truth-free measure built from centroids or probe directions rather than an SAE answers o225's measurement goal directly, and moving it there exposes the decomposition-sensitivity gap (SAE-based versus SAE-free measures) that o225's ideal names.

## (c533) Can a gated linear unit with a signed, shrunk quadratic activation match the performance and data efficiency of GELU, ReLU and SwiGLU gated units on image classification and small-scale language modeling?
- kind: move
- shown to readers: A signed, shrunk quadratic gated activation stays tensor-representable while converging fast and matching GELU and SwiGLU, partly showing stable, efficient activations can keep tensor form.
- raw reason: A polynomial (signed, shrunk quadratic) gated activation that stays tensor-representable while converging fast and matching GELU/SwiGLU partially answers how to design activations that keep tensor form without instability or inefficiency.

## (c552) Do vision transformers contain curve detectors and position detectors like those in CNNs and language models, and how are they built from lower-level features?
- kind: move
- shown to readers: Curve and position detectors recovered from early vision-transformer features are direct evidence that sparse dictionaries give interpretable, concept-recovering latents in ViTs.
- raw reason: Recovering curve and position detectors from SAE features in early ViT layers is direct evidence for o478's concept-recovery and interpretable-latent aspects, and o478 is the ViT-specific goal, so it is clearly the better home than the broader ViT-plus-VLM parent.

## (c553) Can feature circuits reveal how a vision transformer composes features from low-level to class-specific across layers during ImageNet classification?
- kind: move
- shown to readers: It compares whole per-image feature circuits and finds same-class circuits converge in deeper layers, bearing on whether circuit structure itself carries analyzable information.
- raw reason: The candidate treats whole per-image feature circuits as units of comparison and finds that same-class circuits converge in deeper layers, a genuine partial answer that graph-level structure carries analyzable information, though the evidence is qualitative and from vision.

## (c568) Can a sparse autoencoder for vision models be augmented with supervised concept tokens and unsupervised free tokens that give localized, disentangled representations of user-defined concepts?
- kind: move
- shown to readers: Supervised concept tokens trained with mask-based objectives are concept supervision in the training objective, placing it beside other vision work adding semantic supervision to sparse autoencoders.
- raw reason: Supervised concept tokens with mask-based objectives are concept supervision in the training objective, so o616 is clearly a more specific and better home than the broad o8, and it sits beside the vision concept-supervision siblings c2240 and c2241.

## (c572) Does penalizing pairwise cosine similarity between decoder vectors during training reduce feature absorption and composition in sparse autoencoders trained on language model activations?
- kind: move
- shown to readers: Penalizing similarity between decoder vectors lowered feature absorption, at a stated cost, showing that a training-objective change can mitigate absorption.
- raw reason: A decoder-orthogonality penalty lowered absorption toward Matryoshka levels, which is a measured partial answer that a training-objective change mitigates absorption, with a stated cost.

## (c595) Does hyperdimensional probing yield more informative concept extraction than logit-lens-style attribution or sparse autoencoders on analogy completion tasks?
- kind: move
- shown to readers: Comparing SAEs with hyperdimensional probing and logit-lens attribution on concept extraction fits beside other studies of latent-derived concepts against alternative extraction methods.
- raw reason: Comparing SAEs with hyperdimensional probing and logit-lens attribution on concept extraction belongs to o603's aspect on concept quality versus other extractors, alongside c450 and c877.

## (c627) Can top eigendirections of the empirical NTK be computed in large language models without materializing the kernel or the Jacobian?
- kind: move
- shown to readers: Computing top NTK eigendirections in LLMs without building the kernel or Jacobian is about making parameter-level analysis cheap enough to scale to large models.
- raw reason: Its current relation already frames it as making parameter-level analysis scale to LLMs by avoiding the kernel and Jacobian, which is exactly o28's compute-cost goal, so o28 is clearly the better home.

## (c632) Does higher interpretability of a sparse autoencoder predict better steering performance across SAEs of different architectures and sparsity levels, in Gemma-2-2B, Qwen-2.5-3B and Gemma-2-9B?
- kind: move
- shown to readers: Interpretability is only weakly associated with steering performance, so this helps answer which metrics track steering relevance by ruling interpretability out as a sufficient proxy.
- raw reason: Across 90 SAEs, interpretability is only weakly rank-associated with steering performance, so it partly answers which metrics track steering relevance by ruling interpretability out as a sufficient proxy.

## (c637) Are features that modulate wait-token probability in a reasoning-distilled model mostly specific to the finetuned model, the base model, or shared between them?
- kind: move
- shown to readers: In a base-versus-finetuned crosscoder, features driving wait-token behavior are never base-only and often shared, bearing directly on whether such latent classes capture key differences.
- raw reason: The candidate's answer directly addresses the raised question: in a base vs finetuned crosscoder, the features driving a key behavioural difference are never base-only and are often shared, which partly answers whether those latent classes capture important differences, though the model is reasoning-distilled rather than chat-tuned.

## (o194) Why does linear probing performance of sparse features drop on tasks involving subtle morphological changes: dictionary learning technique, model scale, or lack of linear representation of those changes?
- kind: move
- shown to readers: Why sparse-feature probing drops on subtle morphological tasks bears on when latents trail supervised probes, so it fits with comparisons of latents against linear probes.
- raw reason: Asking why sparse-feature probing drops on subtle morphological tasks bears directly on when latents trail in probing, so o464 is a better home than the broad downstream-uses goal.

## (c655) Does training sparse autoencoders with importance-based probabilistic temporal masking reduce feature absorption relative to TopK, JumpReLU and standard SAEs on Gemma-2-2B layer 12?
- kind: move
- shown to readers: Importance-based temporal masking gave the lowest absorption score against several baselines, showing training changes can mitigate absorption, though only on one layer.
- raw reason: Importance-based temporal masking gave the lowest measured absorption score against several baselines, so it bears directly on whether training changes can mitigate absorption, though only on one layer.

## (c660) Does interference between class vectors in the classification head predict the structure of adversarial perturbations in vision transformers, and does this strengthen under tighter bottlenecks or weight decay?
- kind: move
- shown to readers: Varying bottleneck width and weight decay to shift class-vector interference in real vision transformers is a way to manipulate superposition and test its effect on adversarial robustness.
- raw reason: In real vision transformers, c660 varies bottleneck width and weight decay to shift class-vector interference and tracks how attack structure responds, which is a partial answer to how superposition can be manipulated in real models to probe robustness.

## (c672) Do attention output features in GPT-2 small encode absence rules, where a distractor input feature attracts attention and suppresses the output feature?
- kind: move
- shown to readers: Finding distractor input features that attract attention explains part of how attention patterns form from specific interpretable features in a language model.
- raw reason: Identifying distractor input features that act as keys and attract attention attributes part of attention-pattern formation to specific interpretable features, which is a genuine partial answer to the raised question despite its limited coverage.

## (c687) Does steering Gemma2-2b with high-level temporally consistent sparse autoencoder features give a better success-coherence tradeoff than steering with existing sparse autoencoders?
- kind: move
- shown to readers: Comparing steering success and coherence of a new SAE design against existing SAEs fits the question of how well latent steering works, including improved designs and fluency cost.
- raw reason: A steering success-coherence comparison of a new SAE design against existing SAEs fits o463's aspects on improved designs and fluency cost.

## (c688) Do sparse autoencoder features help uncover safety-relevant concepts and spurious correlations in the Anthropic HH-RLHF preference data?
- kind: move
- shown to readers: Using SAE features to surface spurious correlations in preference data is dataset debugging, like other work finding spurious correlations in labelled data, so it suits concept-based debugging.
- raw reason: Surfacing spurious correlations in preference data with SAE features is dataset debugging, like c2115, so o603 is a more specific and better home than o33.

## (c700) Does activating several experts per input plus learnable high-frequency feature scaling improve reconstruction, loss recovered and automated interpretability over single-expert MoE, TopK and Gated SAEs at matched compute?
- kind: move
- shown to readers: A multi-expert mixture-of-experts SAE reaches lower reconstruction error than dense TopK and Gated SAEs at matched compute, evidence on the cost-saving side of combining experts with SAEs.
- raw reason: A multi-expert MoE SAE gives lower reconstruction error than dense TopK and Gated SAEs at matched FLOPs, which is evidence on the compute-efficiency half of the raised question even though it does not test much larger dictionaries.

## (c713) Can sparse autoencoders recover ground-truth features that appear in several orientations, in a toy model, better when they encode the symmetry than standard sparse autoencoders?
- kind: move
- shown to readers: Equivariant SAEs treat a feature across its orientations as one multidimensional unit and recover true toy features better than standard SAEs, an example of multidimensional methods helping.
- raw reason: Equivariant SAEs model each feature across its orientations as one multidimensional unit and recover ground-truth features better than standard SAEs, which partly answers the raised comparison, since the question's methods are examples rather than an exhaustive list.

## (c714) Is sparse autoencoder reconstruction error a reliable indicator of how useful the learned features are for downstream probing on symmetric image data?
- kind: move
- shown to readers: Reconstruction error and downstream probing usefulness can rank inversely, so this shows reconstruction error is not a reliable indicator of how relevant features are downstream.
- raw reason: Reconstruction error and downstream probing usefulness can rank inversely, so the answer partly addresses which metrics track downstream relevance by ruling out reconstruction error as a reliable indicator.

## (c719) Can decomposing GPT-2-small on two factual-recall sentences locate rank-1 parameter subcomponents whose suppression selectively removes the stored athlete-to-sport fact?
- kind: move
- shown to readers: Finding rank-1 subcomponents in GPT-2-small whose suppression removes a stored fact is a qualitative sign that low-rank decomposition can work on real pretrained networks.
- raw reason: Rank-1 (low-rank) subcomponents decomposed in pretrained GPT-2-small and causally tied to a stored fact are a partial, if qualitative, answer to whether low-rank decomposition can be applied to real networks.

## (c724) Does PCA whitening of input activations improve interpretability metrics of ReLU and Top-K sparse autoencoders trained on language model activations, compared with unwhitened training?
- kind: move
- shown to readers: Training on whitened activations makes the reconstruction loss a non-Euclidean distance and improved interpretability metrics, a mixed but real answer on non-Euclidean objectives.
- raw reason: Training on PCA-whitened activations makes the reconstruction loss a Mahalanobis distance in the original space, and it improved sparse probing and other interpretability metrics on language model SAEs, so it gives a genuine, if mixed, partial answer to whether non-Euclidean objectives help.

## (c745) Can an agent that formulates, experimentally tests and refines several parallel explanations produce validated, multi-faceted descriptions of polysemantic or over-general SAE features?
- kind: move
- shown to readers: Testing several explanations interactively narrowed over-broad feature descriptions to specific patterns, showing a refinement technique can make explanations more specific.
- raw reason: Interactive hypothesis testing narrowed over-broad feature descriptions to specific patterns, a qualitative partial answer that a refinement technique can make explanations more specific.

## (c746) Does post-training a sparse autoencoder with concept supervision bind ontology relations to dedicated latent slots and enable causal concept-swap interventions in GPT-2 on synthetic biography question answering?
- kind: move
- shown to readers: Concept supervision gave dedicated latents for causal concept swaps with no post-hoc search, partly showing training can yield controllable features, though only for GPT-2 on synthetic data.
- raw reason: Concept-supervised SAE training produces dedicated slots that support causal concept-swap interventions without post-hoc feature search, which partially answers whether a training objective can yield controllable features directly, though only in GPT-2 on synthetic data.

## (c757) Can anchoring a subset of encoder and decoder directions to known semantic directions improve feature recovery across sparse dictionary learning methods on synthetic data and CLIP image embeddings?
- kind: move
- shown to readers: Anchoring dictionary directions to known semantic directions is concept supervision built into the training objective, so it fits here better than under generic non-sparsity targets.
- raw reason: Anchoring dictionary directions to known semantic directions is supervision from known concepts built into the objective, so it fits o616's concept-supervision goal better than the generic non-sparsity target of o8.

## (c771) How do sparse autoencoder variant, sparsity level, expansion factor and backbone layer depth affect alignment with concept bottleneck model concepts on vision backbones?
- kind: move
- shown to readers: Alignment with concept-bottleneck concepts shifts with expansion factor and sparsity, concrete evidence that a metric based on supervised concepts depends on autoencoder size.
- raw reason: The candidate shows that alignment with concept bottleneck model concepts varies with expansion factor and sparsity, which is concrete evidence that a supervised-concept metric depends on SAE size.

## (c787) Does adversarial training reduce superposition in neural networks, as the hypothesis that superposition causes adversarial vulnerability predicts?
- kind: move
- shown to readers: Adversarial training gave robustness yet sometimes increased superposition, bearing on whether vulnerability really comes from feature interference or from other weaknesses.
- raw reason: Adversarial training gave robustness while expanding superposition in some regimes, across MLPs, CNNs and ResNet-18 on real datasets, so robustness does not simply track less superposition; this partly answers whether vulnerability depends on feature interference or on other weaknesses.

## (c833) Can sparse circuits be extracted from language models of 117M to 70B parameters at tractable cost, with high behavioral preservation, using hierarchical decomposition of transcoder attribution graphs?
- kind: move
- shown to readers: It gives a concrete runtime and memory comparison: the hierarchical transcoder attribution-graph method reaches high preservation in under 30 hours at 70B, while ACDC runs out of memory at 1.4B.
- raw reason: The candidate gives a concrete cross-method runtime and memory comparison: the hierarchical transcoder-attribution method reaches high preservation in under 30 hours at 70B, while ACDC runs out of memory at 1.4B, which partially answers how circuit discovery methods compare in compute at given faithfulness.

## (c851) Can sparse autoencoder features be characterized and causally validated using only weight-space projections onto embeddings, unembeddings and next-layer attention circuits, plus single-feature ablation, without activation data?
- kind: move
- shown to readers: Reading and validating SAE features from weights alone, without activation data, is exactly what this topic covers, alongside work on token alignment and next-layer attention roles.
- raw reason: The question reads and validates SAE features from weights alone without activation data, which is exactly o1116's goal and matches its sibling questions on token alignment and next-layer attention roles; its current relation to o51 admits it stops short of the weight edits that goal is about, so o1116 is clearly the better home and stays within depth and fan-out limits.

## (c856) Does a relevance-propagation-style attribution method (RelP) find more faithful circuit edges and nodes than integrated gradients on neuron circuits in language models?
- kind: move
- shown to readers: It directly compares two attribution methods for finding circuits, showing RelP matches or beats integrated gradients on faithfulness with one backward pass instead of ten.
- raw reason: The answer directly compares two circuit-finding attribution methods, showing that RelP matches or beats integrated gradients on faithfulness with one backward pass instead of ten, which bears directly on the compute-versus-faithfulness comparison the raised question asks for.

## (c865) Does steering GPT-2 Small's residual stream with directions from interacting SAE features push generation toward the corresponding compositional target more than vanilla SAE directions?
- kind: move
- shown to readers: Like other design comparisons in this topic, it tests a dictionary variant against vanilla SAE directions for steering model outputs.
- raw reason: It compares a dictionary variant against vanilla SAE directions for steering, matching o463's existing design-comparison children such as c566.

## (c869) Does a superposition toy model reproduce compute-optimal scaling, where optimal model size grows with compute budget?
- kind: move
- shown to readers: A superposition toy model's loss curves over training compute partly show how loss scales with training steps under superposition, though dataset size isn't varied.
- raw reason: The later paper gives loss curves over training compute in a superposition toy model, which partly answers how loss scales with training steps under superposition even though it does not vary dataset size.

## (c889) Can feature stability across sparse autoencoder training runs, layers and models be measured by the overlap of binary activation patterns on a dataset?
- kind: move
- shown to readers: It proposes an activation-pattern overlap metric that measures functional consistency across seeds, layers and models rather than matching decoder directions directly.
- raw reason: It proposes an activation-pattern IoU metric that measures functional, distributional consistency across seeds, layers and models rather than direct decoder matching.

## (c893) Does splicing a sparse autoencoder into early layers of a diffusion language model reduce masked-token cross-entropy loss, unlike in autoregressive LLMs?
- kind: move
- shown to readers: Autoencoder splicing loss in diffusion language models fits beside other diffusion-model autoencoder and steering studies, a closer fit than the broad question on other model families.
- raw reason: SAE splicing loss in diffusion language models belongs beside c892 and c894 under the narrower diffusion and recurrent goal, which is a clearly better home than the broad parent o23.

## (c913) Can class-token directions be used to classify implicit instances of a class without labeled instances, using zero-shot, contrastive unsupervised, or SAE-based probes on attention heads?
- kind: move
- shown to readers: Comparing SAE-based probes with zero-shot and contrastive probes for classification is a concept-detection comparison, so it suits detection and probing better than a broader topic.
- raw reason: Comparing SAE-based probes with zero-shot and contrastive probes for classification is a concept-detection comparison that fits the detection-specific goal better than the broad parent.

## (o247) How can multiple layers leverage linear representations in tandem, given each layer only applies linear probes yet appears to do more than extract individual features?
- kind: move
- shown to readers: How stacked layers compose computation on linear feature representations is the question of how networks compute natively on features, and it sits near work on multilayer circuits.
- raw reason: How stacked layers compose computation on linear feature representations is exactly the 'how networks compute natively' aim that o620 specializes from o15, and it sits naturally beside the multilayer goal o408.

## (c936) Does training sparse autoencoders with hierarchical constraints preserve reconstruction fidelity and standard SAE benchmark performance compared with independently trained SAEs?
- kind: move
- shown to readers: Hierarchically constrained training notably improved absorption scores while keeping reconstruction, directly showing hierarchical sparse coding can mitigate feature absorption.
- raw reason: Hierarchically constrained SAE training gave notably better absorption scores while keeping reconstruction, which directly answers whether hierarchical sparse coding mitigates absorption.

## (c940) Does clamping latents in discovered function circuits of ESM2 steer generation toward higher-fitness protein variants than per-layer transcoder circuits, contrastive activation addition, or random mutations?
- kind: move
- shown to readers: It compares steering with circuit latents against contrastive activation addition, a representation-based baseline, which is the comparison this question asks about.
- raw reason: It compares steering with circuit latents against contrastive activation addition, a representation-based steering baseline, which is exactly o463's comparison.

## (c958) Do feature correlation strength and firing-magnitude variance change SAE reconstruction and feature recovery on synthetic data, and do architecture rankings stay stable?
- kind: move
- shown to readers: Varying correlation strength in a synthetic benchmark left architecture rankings stable, suggesting arbitrary correlation assumptions matter less, though structured correlations aren't derived.
- raw reason: The candidate adds correlations of varying strength to a synthetic SAE benchmark and finds architecture rankings stable across them, which partially answers the raised question by showing the arbitrary correlation assumption matters less for conclusions, even though it does not derive structured correlations.

## (c959) Can a crosscoder modified with a delta loss, split shared and non-shared latents, and contrastive paired activations recover latents causally responsible for narrow fine-tuning behaviors in 1B–9B language models?
- kind: move
- shown to readers: A crosscoder run on base versus fine-tuned pairs recovered causally validated latents for fine-tuned behaviors, including emergent misalignment, partly answering the broader question.
- raw reason: A sparse dictionary (crosscoder) on base vs fine-tuned pairs recovered causally validated latents for fine-tuning behaviors, including emergent misalignment, which directly gives a partial answer to the raised question.

## (c960) Does the modified crosscoder recover causally relevant fine-tuning latents for more narrowly fine-tuned model organisms than existing SAE-based diffing methods such as fixed-sparsity BatchTopK crosscoders and designated shared features?
- kind: move
- shown to readers: A modified crosscoder recovered validated latents for all 10 fine-tuned organisms versus 4–6 for SAE baselines, showing how well dictionaries expose base-versus-fine-tuned differences.
- raw reason: Showing that one dictionary diffing method recovered validated fine-tuning latents for all 10 organisms, while SAE-based baselines recovered only 4–6, bears on whether and how well sparse dictionaries reveal base-vs-fine-tuned behavioral differences.

## (c961) Can a static sparse-latent crosscoder analysis match the Activation Difference Lens, an agent-based non-SAE method, in identifying fine-tuning objectives of narrowly fine-tuned models?
- kind: move
- shown to readers: Static crosscoder analysis found fine-tuning objectives like emergent misalignment about as well as an agent-based method, but missed subliminal learning, partly answering the broader question.
- raw reason: Static crosscoder analysis identified fine-tuning objectives such as emergent misalignment about as well as an agent-based method, failing to match it on subliminal learning, which partially answers whether dictionary decomposition can identify such differences.

## (c985) Does weighting sampled reasoning paths by a correctness probe on step-level sparse features improve on unweighted self-consistency voting in small LLMs on math word problems?
- kind: move
- shown to readers: Weighting reasoning paths by a sparse-feature correctness probe works as an error monitor at evaluation time, compared against simple voting, so it sits with other sparse-feature monitoring work.
- raw reason: A sparse-feature correctness probe that weights reasoning paths acts as an error monitor at evaluation time and is compared against a simple baseline, so it fits o605's monitoring aspect alongside c1254 better than the broad o33.

## (c1002) Can circles and maps in neural network representations arise without feature correlations in the data, through linearly decodable real-valued variables rather than superposition?
- kind: move
- shown to readers: Circular and map-like features stay linearly accessible through linearly decodable coordinates and sine/cosine values, a concrete case of when nonlinear representations remain linearly readable.
- raw reason: The paper shows that features with nonlinear circular or map-like geometry stay linearly accessible through linearly decodable coordinates and sine/cosine values, which is a concrete case of the condition the raised question asks about.

## (c1026) Is the out-of-distribution compositional failure of sparse autoencoders under superposition caused by the learned dictionary rather than the amortised encoder, in synthetic sparse-latent data?
- kind: move
- shown to readers: It shows sparse autoencoders fail on out-of-distribution compositional inputs and traces the cause to the learned dictionary, directly informing how sparse coding behaves under distribution shift.
- raw reason: It shows SAEs fail on out-of-distribution compositional inputs and locates the cause in the learned dictionary, a direct partial answer.

## (c1027) Can linear probes recover labels under superposition when concepts are compositionally shifted out of distribution, given that labels are linearly separable in concept space?
- kind: move
- shown to readers: Under superposition, concept-linear labels become nonlinear in activations, so linear probes fail under compositional shift while sparse inference succeeds, narrowing when linear access holds.
- raw reason: The paper shows that superposition (latent dimension above activation dimension) can make concept-linear labels nonlinear in activations, so linear probes fail under compositional shift while sparse inference succeeds, which narrows when linear accessibility holds.

## (c1030) Does measuring linear alignment on sparse autoencoder latents, rather than raw activations, restore feature-level alignment between systems in superposition, including when the autoencoder is trained without ground-truth latents?
- kind: move
- shown to readers: In a simulation with known superposition, autoencoder latents, even unsupervised, restore alignment by recovering true features, so disentangling suffices; real networks remain unsettled.
- raw reason: The later simulation with known superposition shows that autoencoder latents, including unsupervised ones approaching the supervised ceiling, restore alignment by recovering the ground-truth features; this partially answers the raised question by showing disentanglement is enough to produce the increase, though it does not settle the case for real networks.

## (c1031) Is linear alignment between pretrained vision models (DINO, CLIP) higher on sparse autoencoder latents than on raw activations?
- kind: move
- shown to readers: Higher cross-model alignment on SAE latents than on raw activations suggests features are shared across models at the SAE level, though this evidence is vision-only.
- raw reason: Finding that cross-model linear alignment is higher on SAE latents than on raw activations is evidence that features are shared across models at the SAE level, so it partially answers the universality question despite being vision-only.

## (c1037) Are neurons in Mixture-of-Experts language model experts less polysemantic than neurons in dense feed-forward layers, as measured by k-sparse probing, and does this depend on routing sparsity?
- kind: move
- shown to readers: Expert neurons are less polysemantic than dense neurons, and the gap widens with sparser routing, naming routing sparsity as a factor favoring monosemanticity in mixture-of-experts models.
- raw reason: The candidate shows that expert neurons are less polysemantic than dense neurons and that the gap widens with sparser routing, which directly names routing sparsity as a factor favoring monosemanticity in MoE models.

## (c1040) Do sparse autoencoder latent clusters in Gemma-2-9B (layer 20) contain simplex-structured subspaces whose barycentric coordinates predict next-token behavior better than any single latent, beyond null clusters?
- kind: move
- shown to readers: Simplex subspaces of SAE clusters predict next-token behavior better than single latents while null clusters do not, preliminary evidence that geometric objects can be the unit of featurization.
- raw reason: Simplex subspaces of SAE clusters predict next-token behavior better than any single latent, while null clusters do not; this is preliminary evidence that geometric objects rather than single directions can serve as the unit of featurization, so it partially answers the raised question.

## (c1041) Can candidate simplex-structured subspaces be discovered without ground-truth latent states by combining SAE features, k-subspace clustering and simplex fitting, and recover known belief geometry in a toy hidden Markov model?
- kind: move
- shown to readers: Recovering all five known simplex components without supervision by clustering SAE features is toy-scale but direct evidence that such clustering can recover multidimensional component features.
- raw reason: Recovering all five known simplex components without supervision by clustering SAE features is direct, if toy-scale, evidence that clustering SAE features can recover multidimensional component features.

## (c1047) Are own-space monosemanticity scores comparable across different vision backbones, such as an image model versus a video model, when computed with sparse autoencoder features?
- kind: move
- shown to readers: It shows the similarity space changes monosemanticity scores: a 2.7x own-space gap shrinks to near parity in a shared CLIP space, bearing on sensitivity to the similarity model.
- raw reason: The candidate measures how much the choice of similarity space changes monosemanticity scores (a 2.7x own-space gap that shrinks to near parity under a shared CLIP space), which partly answers whether a different similarity estimate reduces sensitivity to the similarity model.

## (c1050) Can the distillation loss floor of a narrow student language model be predicted from the teacher's sparse-autoencoder feature statistics and the student's hidden width, with a width-independent baseline?
- kind: move
- shown to readers: Predicting a narrow student's loss floor from a width-based superposition capacity bound partly answers how many features a given width can hold.
- raw reason: Predicting narrow students' loss floor from a superposition-capacity bound in width is a direct partial answer on how many features a width can hold, so o621 is a clearly better home than the broad validity goal o15.

## (c1051) Does a capacity-aware minimum-width formula based on feature sparsity predict loss floors of student autoencoders in Elhage-style toy models of superposition?
- kind: move
- shown to readers: A sparsity-aware minimum-width formula checked against toy-model loss floors is a quantitative bound on how many features a given width can represent.
- raw reason: A sparsity-aware minimum-width formula validated against toy-model loss floors is exactly the kind of quantitative capacity bound o621 asks for, more specifically than o15.

## (c1052) How many features, what sparsity and what importance distribution do sparse autoencoders measure in Pythia-410M residual-stream activations, and is the model itself in superposition?
- kind: move
- shown to readers: Finding that the implied critical width in Pythia-410M exceeds its hidden size is direct empirical evidence that a real language model stores features in superposition.
- raw reason: Finding that the implied critical width in Pythia-410M exceeds its hidden size is direct empirical evidence that a real language model stores features in superposition, so it belongs beside c208 under o485 rather than under the broader o15.

## (c1059) Does randomly replacing input tokens with a mask string during training reduce feature absorption in sparse autoencoders on LLM residual activations, across sparsity levels?
- kind: move
- shown to readers: Masked-token training had a measured but mixed effect on feature absorption, limited to sparse settings, which is still a partial answer on whether absorption can be mitigated.
- raw reason: Masked-token training gave a measured but mixed effect on absorption that is limited to sparse settings, which is still a partial answer about whether absorption can be mitigated.

## (c1060) Does masked-token training improve out-of-distribution probing performance of sparse autoencoder latents relative to the unmasked baseline and to probes on raw LLM activations?
- kind: move
- shown to readers: Out of distribution, an improved SAE narrows but does not close the gap to dense probes on raw activations, giving empirical evidence on whether better SAEs can match or beat dense probes.
- raw reason: The candidate directly compares the OOD probing performance of SAE latents with dense probes on raw activations, and finds that an improved SAE narrows but does not close the gap; this is empirical evidence on how far better SAEs move toward, or past, dense probes OOD, so it is a partial answer to the raised question rather than a shared topic.

## (c1085) Does expert routing in a mixture-of-experts language model separate tokens by syntactic class rather than word frequency, and how does this vary with layer depth?
- kind: move
- shown to readers: Routing that separates tokens by syntactic class, with a layer-depth gradient, shows what experts specialize in and bears on whether expert coherence depends on layer depth.
- raw reason: Finding that routing separates tokens by syntactic class, with a depth gradient, directly answers what MoE experts specialize in and bears on the layer-depth dispute in o848, so o580 is clearly a better home than the generic architectural-units goal.

## (c1086) Do linear-router mixture-of-experts models support expert steering comparable to cosine-router models, and does cosine routing make expert function easier to read?
- kind: move
- shown to readers: Whether router type affects how readable and steerable experts are bears on when an expert works as an interpretable, controllable unit, adding router design as another factor.
- raw reason: Whether router type governs how readable and steerable experts are bears directly on when an expert acts as an interpretable, controllable unit, and it adds router design as a further factor behind o580's disputes.

## (c1092) Is there a critical density of simultaneously active features in an overcomplete random spherical dictionary beyond which composing features by vector addition inevitably produces spurious activations?
- kind: move
- shown to readers: A critical density of active features before additive composition causes spurious activations is a limit on how many features a network can hold under tolerated interference.
- raw reason: A critical density of simultaneously active features before additive composition produces spurious activations is a limit on feature count under tolerated interference, which is o621's own question.

## (c1093) Does ReLU rectification turn correlation-induced variance fluctuations in feature interference into a systematic positive drift that accumulates under composition?
- kind: move
- shown to readers: Analytically, ReLU rectification turns correlation-driven fluctuations into an accumulating positive drift, partly answering when ReLU filtering fails to dominate interference.
- raw reason: The candidate shows analytically that, under a high-bias Gaussian interference model, ReLU rectification turns correlation-induced fluctuations into an accumulating positive drift rather than filtering them out, which partially answers when ReLU-based filtering fails to dominate, even though it gives no autoencoder experiments or full phase boundary.

## (c1094) Do structured semantic features from CLEVR images (extracted from Qwen-VL) show an earlier compositional collapse threshold than the random-dictionary prediction?
- kind: move
- shown to readers: Structured features collapsing earlier than the random-dictionary bound narrows how feature-capacity limits apply when features are correlated, so it fits the capacity question.
- raw reason: Structured features collapsing earlier than the random-dictionary bound narrows how capacity limits apply to correlated features, which fits o621 (alongside o883) far better than the general validity goal.

## (o285) Do multilayer perceptron blocks act as error-correcting operators that reset accumulated interference between features across layers in transformers?
- kind: move
- shown to readers: Whether MLP blocks reset interference building up across layers bears on accuracy limits of multilayer computation in superposition, like the question on reliability of multilayer circuits.
- raw reason: Whether MLP blocks reset interference that accumulates across layers bears directly on the accuracy limits of multilayer computation in superposition, making it a natural sibling of o408 under o620.

## (c1102) Can the early-training weights of attention-only transformers trained with next-token prediction on natural text be written in closed form via leading terms of the gradients?
- kind: move
- shown to readers: Leading-term gradient formulas predict weights step by step from corpus statistics, a gradient-based alternative to discrete snapshots, if only for early training of attention-only models.
- raw reason: Closed-form leading-term gradient expressions predict how weights evolve step by step from corpus statistics, a gradient-based alternative to discrete snapshots, which is a genuine though narrow partial answer for early training in attention-only transformers.

## (c1113) Can the identifiability of unsupervised concept extraction be reduced to characterizing the intersection of two sets of valid transitions, for latent generative models with stochastic mixing?
- kind: move
- shown to readers: Identifiability up to a general group of transitions gives an equivalence class broader than permutation and scaling, the kind of broader feature equivalence asked about here.
- raw reason: Identifiability up to a general transition group gives an equivalence class broader than permutation and scaling, which bears directly on the raised question.

## (c1116) Do sparse autoencoders trained on Llama3.1-8B layer-19 activations capture continuous concept manifolds as compact atom groups, or spread them across many localized features?
- kind: move
- shown to readers: Evidence that SAE features fragment multi-dimensional manifolds into localized, overlapping detectors bears directly on whether single SAE features can faithfully mediate multi-dimensional features.
- raw reason: Empirical evidence on Llama3.1-8B that SAE features fragment multi-dimensional manifolds into localized, overlapping detectors directly bears on whether individual SAE features can serve as faithful mediators for multi-dimensional features.

## (c1117) Under what conditions can a sparse autoencoder capture a low-dimensional manifold, either as a compact subspace or by tiling it with localized features?
- kind: move
- shown to readers: Stating when an SAE captures a manifold as a compact group versus tiling it with localized features narrows when single SAE units can mediate multi-dimensional features.
- raw reason: Stating when an SAE captures a manifold as a compact atom group and when it tiles it with localized features narrows when SAE units can mediate multi-dimensional features, which is a genuine partial answer.

## (c1119) Can groups of SAE features that jointly represent a manifold be discovered without supervision, and which feature-similarity measure works best?
- kind: move
- shown to readers: Clustering SAE features by co-activation or Ising couplings recovers manifold groups, unlike decoder cosine or Pearson correlation, showing how such clustering can work.
- raw reason: Showing that clustering SAE features by conditional co-activation or Ising couplings recovers manifold groups, while decoder cosine and Pearson correlation do not, partly answers whether clustering SAE features recovers multidimensional features and narrows how it can work.

## (c1120) Do individual deep-channel inversions of CNN classifiers retain global scene content, and do positive- and negative-weight class components cancel to concentrate on the foreground?
- kind: move
- shown to readers: Single deep CNN channels carrying mixed global scene content, with class focus emerging only when channels combine, is direct evidence on whether a channel responds to one feature or a mixture.
- raw reason: Finding that single deep CNN channels carry mixed global scene content, with class focus only emerging when channels combine, is direct evidence on whether channels respond to one feature or a mixture, so o573 fits it better than the broad unit-of-decomposition goal.

## (c1126) Do released sparse-autoencoder decoders carry more linear cross-talk than shape-matched random codes, and does the excess depend on the trained model's content rather than the autoencoder fitting procedure?
- kind: move
- shown to readers: Testing whether excess decoder cross-talk comes from the model's content rather than the autoencoder fitting procedure speaks directly to whether superposition is real or an analysis artifact.
- raw reason: Testing whether excess decoder cross-talk depends on the model's content rather than the autoencoder fitting procedure directly addresses o485's question of real superposition versus an artifact of the analysis method, making o485 clearly the better home.

## (c1137) Do sparse autoencoder features trained on one Alzheimer's cohort replicate in an independent cohort without retraining?
- kind: move
- shown to readers: Applying a frozen sparse autoencoder to an independent cohort tests performance on shifted inputs, and it reports high replication.
- raw reason: Applying a frozen SAE to an independent cohort tests performance on shifted input data and reports high replication.

## (c1155) Do sparse autoencoders trained on base-versus-fine-tuned activation differences isolate a year-triggered SQL injection backdoor better than L1-trained crosscoders in a small fine-tuned language model?
- kind: move
- shown to readers: Autoencoders trained on base-versus-fine-tuned activation differences isolated a fine-tuning-induced backdoor, a concrete partial answer on finding behavioral differences between base and fine-tuned models.
- raw reason: SAEs trained on base-vs-fine-tuned activation differences isolated a fine-tuning-induced backdoor behavior, a concrete partial answer to the raised question.

## (c1160) Does a tree-structured sparse autoencoder match Matryoshka SAEs on feature absorption, splitting, composition, reconstruction, interpretability and scaling on GPT-2 small?
- kind: move
- shown to readers: A tree-structured hierarchical SAE matching Matryoshka SAEs on absorption is direct evidence that hierarchical sparse coding can mitigate feature absorption.
- raw reason: A tree-structured hierarchical SAE matching Matryoshka on absorption is direct evidence that hierarchical sparse coding can mitigate absorption.

## (c1170) Do bilinear autoencoders trained with different sparsity penalties or geometric priors recover the same input subspace and the same individual latents?
- kind: move
- shown to readers: Low matching of individual latents but high agreement of the global subspace shows that subspace alignment works as a consistency notion beyond permutation matching.
- raw reason: The answer contrasts low individual-latent matching with high global-subspace agreement, showing subspace alignment works as a consistency notion beyond permutation matching.

## (c1171) Can sparse autoencoders with quadratic latents be trained efficiently, with geometry read directly from weights?
- kind: move
- shown to readers: Bilinear autoencoders are an efficient architecture whose quadratic latents explicitly capture 2-way nonlinear feature interactions, partly answering the question though not reaching higher orders.
- raw reason: The candidate shows that bilinear autoencoders are an efficient architecture whose quadratic latents explicitly capture 2-way nonlinear feature interactions, which partially answers the raised question even though it does not reach higher orders.

## (c1173) Can a sparse mixture of low-bottleneck multi-layer autoencoders directly learn multidimensional feature manifolds from Gemma 2 2B and 9B residual stream activations without supervision?
- kind: move
- shown to readers: A mixture of low-bottleneck autoencoders learns ring, line and hue manifold geometry from Gemma activations unsupervised, with most experts interpretable, partly showing a feature's metric space can be learned.
- raw reason: The mixture of low-bottleneck autoencoders learns ring, line and hue manifold geometry from Gemma activations without supervision, and most experts were interpretable, so it directly gives a partial answer to whether a feature's metric space can be learned rather than hypothesised while staying interpretable.

## (c1183) Do latents of standard crosscoders depend functionally on many layers, as their near-uniform decoder weight norms across layers suggest?
- kind: move
- shown to readers: Decoder-norm spread misstates how features are spread across layers; a functional cross-layer coherence metric partly shows how to measure superposition for layer-distributed features.
- raw reason: It shows that decoder-norm spread misstates how features are distributed across layers and supplies a functional cross-layer coherence metric, which partly answers how features distributed across layers should be accounted for when measuring superposition.

## (c1191) Can a small set of SAE features chosen by toxic-versus-clean firing frequency act directly as a rule-based multilingual toxicity classifier on Qwen3 models?
- kind: move
- shown to readers: A toxicity classifier built from a few SAE features is a result about detecting concepts with sparse latents, so it fits with work comparing them to probes and other baselines.
- raw reason: A toxicity classifier built from a few SAE features is a concept-detection result akin to c83, so the detection-specific goal is the better place.

## (c1195) Does training a sparse autoencoder with concept-aware contrastive learning and a nonlinear encoder improve concept unlearning in text-to-image diffusion models, especially joint style–object unlearning, versus prior methods?
- kind: move
- shown to readers: Style unlearning in diffusion models involves textural, global concepts that need no spatial masks, so it partly shows supervised concepts can extend beyond mask-friendly ones.
- raw reason: Concept-aware supervised SAE training on image diffusion models handles style concepts, which are textural and global and need no spatial masks, so it gives a genuine if single-benchmark partial answer to whether supervised SAE concepts extend beyond mask-segmentable ones.

## (c1201) Does the replacement test transfer to Mamba-2 and RWKV-7, and does alignment between atoms and native writes depend on the host's write rule?
- kind: move
- shown to readers: Testing atom replacement across Mamba-2, RWKV-7 and Gated DeltaNet extends a recurrent-state result, so it fits the recurrent and state-space question better than the broader cross-family one.
- raw reason: Transfer of the rank-1 atom replacement test across Mamba-2, RWKV-7 and Gated DeltaNet directly extends c1198 on recurrent state, so it fits o1113 better than the broad o23.

## (c1208) Can a single LLM task be supported by multiple structurally distinct, low-overlap circuits or sheaves that are each faithful, sparse and complete, in GPT-2 on common circuit-discovery benchmarks?
- kind: move
- shown to readers: Finding many low-overlap circuits that are faithful, sparse and complete for one task shows that stricter criteria accounting for excluded components do not restore uniqueness.
- raw reason: Circuits that are faithful, sparse and complete already account for excluded components, so finding many low-overlap circuits for one task directly shows these stricter criteria do not restore uniqueness.

## (c1210) Does the indirect object identification task in GPT-2 contain a minimal sheaf whose individual edges are indispensable, or can each edge be avoided?
- kind: move
- shown to readers: Each edge of the indirect object identification sheaf can be avoided by equally good alternatives, a case of non-identifiability that partly answers whether identifiability is achievable.
- raw reason: Showing that every edge of the IOI sheaf can be avoided by other equally good sheaves is a concrete empirical instance of non-identifiability, so it partially answers the raised question.

## (c1211) Does high-dimensional superposition imply that multiple structurally distinct, low-overlap circuits can be equally faithful to the same task behaviour?
- kind: move
- shown to readers: A proof that superposition allows several low-overlap, equally faithful circuits shows circuit explanations are underdetermined, which speaks directly to whether identifiability is achievable.
- raw reason: A proof that superposition yields several low-overlap, equally faithful circuits establishes underdetermination of circuit explanations, which addresses the raised question directly.

## (c1216) Do widely used sparse autoencoder interpretability metrics satisfy the necessary condition that proxy polysemanticity decreases as rate and distortion worsen, on Gemma sparse autoencoders?
- kind: move
- shown to readers: Applying a check that needs no ground truth to widely used metrics on real Gemma SAEs finds none clearly passes, a partial negative answer on whether they measure SAE quality correctly.
- raw reason: Applying a ground-truth-free check to widely used metrics on real Gemma SAEs shows that none clearly satisfies it, which directly gives a partial negative answer to whether these metrics correctly measure SAE quality on real LLMs.

## (c1239) Can a supervised probe that jointly learns linearly predictable features of a continuous concept and their encoding directions recover representation manifolds in superposition within LLM residual streams?
- kind: move
- shown to readers: The probe recovers interpretable time and space manifolds without a hand-specified geometry, partly answering how a feature's metric space can be learned, though it still needs concept labels.
- raw reason: The probe learns features and their encoding directions and recovers interpretable time and space manifolds without a hand-specified geometry, which partially answers the raised question even though it still needs concept labels.

## (c1242) Does the human interpretability of vision model features correlate with the model's downstream performance on ImageNet classification, semantic segmentation and perceptual grouping, across six vision transformers?
- kind: move
- shown to readers: Finding that human interpretability of ViT SAE features does not track classification and segmentation performance speaks to interpretable latents for those tasks, in vision transformers only.
- raw reason: The finding that human interpretability of ViT SAE features does not track classification and segmentation performance bears directly on o478's question of interpretable latents for those tasks, and the result is ViT-only, so it belongs under the ViT-specific goal.

## (c1243) Which representational properties (feature locality, alignment with human visual strategies, fine- or coarse-grained human similarity judgments) predict the human interpretability of vision model features across six vision transformers?
- kind: move
- shown to readers: Locality and coarse semantic alignment predicting the interpretability of ViT SAE features partly answers what makes vision transformer latents interpretable, next to other studies of ViT SAE features.
- raw reason: Identifying locality and coarse semantic alignment as predictors of the interpretability of ViT SAE features partially answers what makes ViT latents interpretable, and it sits naturally beside c551 and c250 under the ViT-specific goal o478.

## (c1246) Does distribution shift in hidden activations misalign the subspace of an in-distribution-trained dictionary explainer from the OOD-active subspace, and does this misalignment bound excess OOD projection loss?
- kind: move
- shown to readers: It characterizes how a dictionary trained on in-distribution data degrades under shift, through subspace misalignment that bounds excess out-of-distribution loss, with error growing as shift worsens.
- raw reason: It directly characterizes how an ID-trained dictionary degrades under shift, through subspace misalignment that bounds excess OOD loss, with error rising with shift severity.

## (c1285) Can a sparse autoencoder trained on linearly residualized activation trajectories of a text-to-image diffusion model yield latents that each follow one feature across timesteps and act mainly at a single denoising transition?
- kind: move
- shown to readers: Latents that follow one feature across timesteps and act at a single denoising transition partly show that cross-step techniques can help interpret multi-step diffusion models.
- raw reason: Latents that track one feature across timesteps and localize to single denoising transitions in multi-step SD1.5 partially answer whether cross-step techniques aid interpretation of multi-step diffusion models.

## (c1289) Does training SAEs on affine cross-layer residuals reduce decoder-direction redundancy compared with SAEs trained on raw activations, and what does it cost in explained variance, in Pythia-1.4B and Gemma-2-9B?
- kind: move
- shown to readers: Training SAEs on cross-layer residuals accounts for residual-stream carry-over and gives a cross-layer measure of decoder redundancy, partly answering how to measure superposition across layers.
- raw reason: Training SAEs on affine cross-layer residuals explicitly accounts for residual-stream carry-over and yields a cross-layer measure of decoder redundancy, a partial answer to measuring superposition across layers through residual connections.

## (c1300) Is a distributional Wasserstein feature distance invariant to activation rescaling, stable under perturbation, and able to recover true matches and groupings under finite-sample margin conditions?
- kind: move
- shown to readers: Recovery guarantees for groupings under a distributional distance extend cross-layer matching from one-to-one pairs to group-level matches, partly answering what goes beyond one-to-one matching.
- raw reason: Recovery guarantees for supernode groupings under a distributional distance extend cross-layer correspondence beyond one-to-one pairs to group-level matches, a partial answer to the raised question.

## (c1318) Can sparse autoencoder features be labelled with a supervised pipeline based on single-feature probes and a calibrated F1 match against multi-label datasets such as Stack Exchange tags?
- kind: move
- shown to readers: An automated SAE feature-labelling pipeline shows label quality, judged by steering toward the labelled concept, varies across Stack Exchange forums, partly answering how explanations differ by technical domain.
- raw reason: The candidate's automated SAE feature-labelling pipeline shows that label quality, measured by how well labels steer toward the labelled concept, varies across Stack Exchange forums; that is a genuine though limited partial answer to the technical-domain half of the raised question, not just a shared topic.

## (c1321) Is a stable sparse autoencoder dictionary sufficient for identifiable sparse codes, and under what conditions are dictionary and codes provably near-identifiable?
- kind: move
- shown to readers: Proving both an impossibility result and sufficient conditions for near-identifiability of SAE dictionaries and codes narrows when feature consistency guarantees can hold.
- raw reason: It proves both an impossibility result and sufficient conditions for near-identifiability of SAE dictionaries and codes, which narrows when consistency guarantees can hold.

## (c1325) Can polysemantic neurons in pretrained vision models be split into more monosemantic subunits that exactly preserve the original function, without labels or auxiliary-model training?
- kind: move
- shown to readers: Splitting polysemantic vision neurons into function-preserving subunits serves lossless single-concept splitting and sits beside other splitting methods, rather than being about reducing reconstruction error.
- raw reason: Splitting polysemantic vision neurons into function-preserving subunits by clustering their upstream contributions directly serves o575's aim of lossless single-concept splitting, sitting beside c297 and c407 and feeding the method-comparison gap o843, whereas under o5 it is only a non-dictionary alternative to reducing sparse-dictionary reconstruction error.

## (c1326) Does concept-specific steering on disentangled subunits remove a target concept from a vision-language model's captions while retaining other content better than steering on original neurons or SAE features?
- kind: move
- shown to readers: Steering on disentangled subunits kept more non-target content than steering on SAE features in a vision-language model, suggesting SAE features carry entangled related content and so steer imprecisely.
- raw reason: In a vision-language model, steering on disentangled subunits preserved more non-target content than steering on SAE features, which points to SAE features carrying entangled related content and so partly answers why their steering is imprecise.

## (c1329) Do dimension-level activation outliers, where a dimension's mean is large relative to its per-token variation, cause dead features in TopK sparse autoencoders at initialization, and does their severity predict death rates?
- kind: move
- shown to readers: Outlier dimensions shift pre-activations so anti-aligned features start dead, a geometry-based mechanism predicting death rates, partly answering how skewed activation geometry causes dead features.
- raw reason: The candidate gives a causal, geometry-based mechanism for dead features: a dominant mean direction shifts pre-activations so anti-aligned features start dead, and this predicts death rates across 454 model-layers, which partially answers what mechanism links skewed activation geometry to dead features even though it concerns outlier dimensions rather than attention-output rank.

## (c1330) How do dead features in sparse autoencoders revive during training, and why does the auxiliary-loss revival method help at moderate but not high outlier severity?
- kind: move
- shown to readers: Its answer separates quick revival of competition-driven dead features from slower recovery of optimization-limited ones, bearing directly on the optimization-versus-competition question.
- raw reason: The answer directly separates competition-driven TopK deaths, which revive quickly, from optimization-limited ReLU deaths, which recover only as the bias learns the mean, so it partially answers the raised question's optimization-versus-competition dichotomy.

## (c1332) Why does residual dead-feature rate persist after mean-centering in some layers, and can PCA whitening remove it?
- kind: move
- shown to readers: On real high-dimensional activations, extreme variance concentration is tied to dead features and PCA whitening removes them, bearing on how whitening changes conditioning.
- raw reason: On real high-dimensional sequence-model activations, the candidate links extreme variance concentration (an ill-conditioning measure, 4 of 4096 components carrying 99% of variance) to dead features, a gradient-starvation outcome, and shows PCA whitening removes them; this partly answers the raised question even though it covers biological rather than text language models and gives no direct gradient analysis.

## (c1346) Does a sparse dictionary fit on what a reference-panel feature library fails to reconstruct recover LoRA-injected hidden objectives in 7–9B instruction-tuned models, compared with per-target SAEs and crosscoders?
- kind: move
- shown to readers: A sparse dictionary fit on the unreconstructed residual located LoRA-injected hidden objectives, and suppressing them removed the behavior, so it finds fine-tuning-induced behavior changes.
- raw reason: A sparse residual dictionary located LoRA-injected hidden objectives (fine-tuning-induced, scheming-like behaviors), and suppressing them removed the behavior, which addresses the raised question.

## (c1355) Can parameter-space perturbations built from decomposition components via compressed sensing selectively disrupt a language model's behavior on the examples where a component is important?
- kind: move
- shown to readers: Perturbing parameters along gradient-derived directions selectively changes predictions on the relevant examples, which tests whether eigendirection-like features are causally relevant.
- raw reason: The candidate partially answers the raised question: it shows that parameter-space perturbations along gradient-derived directions selectively change predictions on the relevant examples, and its SVD-on-gradients baseline is closely tied to empirical-NTK eigendirections (the eNTK is the per-example gradient Gram matrix), so it bears on whether such directions are causally relevant rather than merely sharing the topic.

## (c1359) Must a standard sparse autoencoder with single-direction decoders split a multi-dimensional feature across many latents, and does the ℓ1-regularized objective favor non-basis directions?
- kind: move
- shown to readers: A theoretical result shows single-direction-decoder SAEs must split a multi-dimensional feature across many latents, a partly negative answer on whether individual latents are good mediators.
- raw reason: The theoretical result that single-direction-decoder SAEs must split a multi-dimensional feature across many latents gives a partial negative answer to whether individual latents are appropriate mediators for such features.

## (c1365) Which sparse autoencoder architectures and settings best balance sparsity, reconstruction, orthogonality, dead features and monosemanticity on vision transformer representations?
- kind: move
- shown to readers: It compares SAE architectures on vision transformer features and finds BatchTopK best on dead features and monosemanticity, partly answering whether BatchTopK helps.
- raw reason: The later paper directly compares SAE architectures on vision transformer representations and finds BatchTopK gives the best trade-off on dead features and monosemanticity, which partly answers whether BatchTopK improves feature utilization and interpretability, even though it does not cover medical embeddings or Matryoshka.

## (c1366) Can cross-layer causal concept circuits, built by ablating sparse autoencoder features, trace how a vision transformer composes concepts toward a prediction, and support localizing concepts and diagnosing failure modes?
- kind: move
- shown to readers: Cross-layer concept circuit graphs serve as the unit of analysis to localize concepts and diagnose failures, partly showing feature graphs can be studied directly, though mostly qualitatively.
- raw reason: The candidate uses cross-layer concept circuit graphs as the unit of analysis to localize concepts and diagnose failure modes, which partially answers whether feature graphs can serve as units of study, though the evidence is mostly qualitative.

## (c1376) Do activation-trained explanations of SAE features distinguish dissimilar features better than Neuronpedia explanations, as measured by explanation similarity across vector-distant feature pairs?
- kind: move
- shown to readers: An activation-trained explainer cut semantically colliding explanations from 15.92% to 3.74%, showing a technique can make latent explanations more specific, though without contrast pairs.
- raw reason: An activation-trained explainer measurably cut semantically colliding explanations from 15.92% to 3.74%, a partial empirical answer that a technique can make latent explanations more specific, though it does not use contrast pairs.

## (c1381) Do trigger and malicious-output tokens in a sleeper-agent language model show higher crosscoder feature interactions than ordinary tokens?
- kind: move
- shown to readers: Using crosscoder feature interactions to detect sleeper-agent triggers and malicious outputs tests a defense against a safety failure, so it fits the safety-defense question better.
- raw reason: Detecting sleeper-agent triggers and malicious outputs with crosscoder feature interactions directly tests a defense against a safety failure, so it fits the safety goal better than the generic downstream-uses goal.

## (c1396) Do SAE features that are individually non-reproducible across seeds nonetheless span reproducible lower-rank subspaces of decoder space?
- kind: move
- shown to readers: Features unstable as individual latents still span reproducible decoder subspaces across seeds, a direct case of equivalence at the subspace level rather than per feature.
- raw reason: It shows that features unstable as individual latents still span reproducible decoder subspaces across seeds, a direct instance of subspace-level equivalence.

## (c1398) How does the share of stable and unstable SAE features vary with base model, layer, dictionary size, SAE architecture, training length, and trained versus random transformers?
- kind: move
- shown to readers: Instability falls with more training but plateaus above zero across dictionary sizes and architectures, attributing part of it to optimization and leaving a residual cause.
- raw reason: Instability falls with more training but plateaus at a non-zero level across dictionary sizes and architectures, which directly apportions part of real-activation instability to optimization and leaves a residual cause.

## (c1403) Can harmful prompts be flagged at the last prefill token, without a trained guard model or labeled data, using sign agreement with a few harm-concept anchor words?
- kind: move
- shown to readers: Flagging harmful prompts without a trained guard model is a guard-style safety filter, so it sits beside other hazardous-request detection in work on defending models against safety failures.
- raw reason: Flagging harmful prompts without a trained guard is a guard-style safety filter that sits naturally beside c1637's hazardous-request detection, so the safety-defense goal is the more specific and better home.

## (c1405) Does adding a small parallel low-rank linear bottleneck to a sparse autoencoder reduce dense latents and improve extraction quality on Gemma-2-2B layer 12 residual-stream activations?
- kind: move
- shown to readers: A parallel low-rank bottleneck that absorbs a dense subspace cuts dense latents by up to 84%, suggesting many dense latents stand in for a true dense component, though without a per-latent test.
- raw reason: A parallel low-rank bottleneck that absorbs a dense subspace and cuts dense latents by up to 84% partly answers the raised question: it suggests many dense latents stand in for a true dense component and offers a way to separate that component from the sparse dictionary, though it gives no per-latent test.

## (c1408) Do sparse autoencoder dictionaries encode the low-rank dense component of Gemma-2-2B layer 12 compactly, or redundantly across many features?
- kind: move
- shown to readers: Removing the 24 bottleneck dimensions destroys topic information while ablating hundreds of aligned sparse features barely matters, showing a true dense component smeared redundantly across latents.
- raw reason: The ablation contrast partly answers the raised question at the subspace level: removing the 24 bottleneck dimensions destroys topic information, while ablating hundreds of aligned sparse features barely matters, which shows a true dense component exists and is smeared redundantly across SAE latents.

## (c1420) Can timestep-conditioned transcoders on MLP sublayers of multimodal diffusion transformer double-stream blocks support exact feature-to-feature attribution graphs and circuit tracing of generation?
- kind: move
- shown to readers: Timestep-conditioned transcoders give exact attribution graphs and compact circuits on FLUX.1, showing circuit methods can interpret a larger diffusion model across timesteps.
- raw reason: Timestep-conditioned transcoders that give exact attribution graphs and compact circuits on FLUX.1 are a direct partial answer to whether circuit methods can interpret a larger diffusion model across timesteps.

## (c1429) Does a cascaded sparse autoencoder, with a second SAE trained on the first SAE's decoder weights, yield more coherent hierarchical visual concepts in multimodal LLMs than other SAE baselines?
- kind: move
- shown to readers: A cascaded, hierarchically structured SAE beat flat and Matryoshka baselines on hierarchical concept coherence, partly showing structured dictionaries can beat flat ones.
- raw reason: A cascaded, hierarchically structured SAE beat flat and Matryoshka baselines on hierarchical concept coherence across models and datasets, which directly gives a partial answer on structured versus flat dictionaries.

## (c1430) Do concept groups learned by a second-level sparse autoencoder support effective group-level steering of Qwen3-VL-4B outputs, relative to Matryoshka SAE groups and single features?
- kind: move
- shown to readers: Steering with whole concept groups beat the best single feature and Matryoshka groups, so groups work better than single features for steering, informing the right scale of analysis.
- raw reason: Whole concept groups steered better than the best single feature and than Matryoshka groups, so the group level beats the single feature for steering, which partly answers the scale-of-analysis question.

## (c1431) Why do stacked SAEs with a sparser bottleneck and Matryoshka SAEs with shared nested prefixes fall short at learning multi-level concepts?
- kind: move
- shown to readers: Under an idealized linear model, reusing nested prefixes amplifies nuisance-direction errors, a theoretical account that partly explains how hierarchy emerges in Matryoshka SAEs.
- raw reason: The candidate gives a theoretical account of Matryoshka SAEs' hierarchical learning, showing under an idealized linear model that nested-prefix reuse amplifies nuisance-direction errors, which partially answers how hierarchy emerges theoretically even though it does not use ordered autoencoding or information bottleneck methods.

## (c1438) How does the optimal L2 reconstruction loss of a tied-weight one-layer autoencoder with odd power activation scale with hidden dimension and input sparsity, for sparse inputs with equal feature importance?
- kind: move
- shown to readers: Tight bounds on how far superposition beats the orthogonal baseline as width and sparsity vary show how much feature capacity a given width allows, ruling out capacity beyond order p·d^m.
- raw reason: Tight bounds on how far superposition beats the orthogonal baseline as hidden dimension and sparsity vary partly answer how much feature capacity a given width affords, ruling out capacity beyond order p·d^m.

## (c1445) Can mechanisms found by targeted parameter decomposition be used to ablate or rewire memorized sequences in a 12-block Pile transformer without side effects on other inputs?
- kind: move
- shown to readers: Running targeted decomposition on a 12-block Pile transformer shows decomposition can be kept tractable beyond toy models, though only for easy memorized sequences.
- raw reason: Targeted decomposition restricts the problem to keep it tractable, and running it successfully on a 12-block Pile transformer is a partial demonstration that decomposition can be applied beyond toy models, though only to easy memorized sequences.

## (o349) How can the quality of feature hierarchies learned or recovered by decomposition methods be evaluated without a ground-truth hierarchy?
- kind: move
- shown to readers: Judging learned feature hierarchies when no true hierarchy exists is part of validating and evaluating hierarchical structure, so it fits there better than under general feature geometry.
- raw reason: Evaluating hierarchies without a ground-truth hierarchy partly answers o1124's explicit aim of validating and evaluating hierarchical structure, fitting its 'Validation and evaluation of learned hierarchy' aspect far more closely than o9's broad geometry goal, and the move stays within max depth and the fan-out band (10 children).

## (c1454) Does increasing dictionary size (overcompleteness) in sparse autoencoders trained on CLIP and DINOv2 image embeddings reduce alignment with human-annotated concepts under targeted attribute perturbations?
- kind: move
- shown to readers: Measuring how alignment with human-annotated concepts changes as dictionary size grows, with non-monotone trends, speaks directly to how scale-dependent concept-based SAE metrics are.
- raw reason: The candidate measures directly how alignment with human-annotated concepts changes with dictionary size, and finds non-monotone trends, which partly answers how scale-dependent supervised-concept metrics are.

## (c1455) Do metrics that compare sparse autoencoder latents with human-annotated concepts, and perturbation-based alignment, distinguish trained vision SAEs from untrained SAEs and random activations better than existing proxy metrics?
- kind: move
- shown to readers: Concept-matching and perturbation scores that drop for untrained and random SAEs tackle existing metrics' failure to tell them from trained ones, informing how to build such metrics.
- raw reason: The raising paper's core finding is that existing metrics fail to separate trained from random models. Proposing concept-matching and perturbation-based scores that drop sharply for untrained and random SAEs addresses that failure directly and narrows how such metrics could be built.

## (c1456) Does a greedy many-to-one matching of sets of SAE latents to annotated attributes align better with human-annotated concepts than one-to-one latent matching in vision SAEs?
- kind: move
- shown to readers: Matching sets of latents to annotated concepts beats one-to-one matching in vision SAEs, which suggests concepts spread across groups of latents that single-latent metrics miss.
- raw reason: The candidate's result directly bears on the raised question: matching sets of latents to annotated concepts outperforms one-to-one matching, which is partial evidence (in vision SAEs, though the extra freedom of set matching may inflate it) that concepts are spread across groups of latents in ways individual-latent metrics miss.

## (c1459) Do LLM residual-stream activations show feature-specific error correction, i.e. higher sensitivity to perturbations along candidate feature directions than along mixtures of them, versus non-feature directions?
- kind: move
- shown to readers: Finding feature-specific error correction in LLM residual streams partly shows whether transformers reset accumulated feature interference across layers, though it does not single out MLP blocks.
- raw reason: The candidate finds feature-specific error correction in LLM residual streams, which partly answers whether transformers reset accumulated feature interference across layers, though it does not isolate MLP blocks as the mechanism.

## (c1461) Can a quadratic-form (L2) response to perturbations privilege more feature directions than the residual-stream dimension under superposition?
- kind: move
- shown to readers: A quadratic response can favor at most as many directions as the model dimension, which narrows which functional forms could explain superposition; higher exponents could favor more.
- raw reason: The candidate partly answers the raised question by narrowing which functional forms could account for superposition: a quadratic (L2) response can privilege at most as many directions as the model dimension, while exponents above 2 can privilege more.

## (c1463) How do additive steering and suppression with sparse-autoencoder features vary across layer depth in LLaVA-v1.6-Mistral-7B?
- kind: move
- shown to readers: Layer-by-layer steering and suppression results in LLaVA are specific to a vision-language model, so they sit best with the other vision-language steering studies.
- raw reason: This layer-depth steering result is specific to a vision-language model, so it fits better in o480, the VLM-specific branch, beside the other VLM steering results (c1462, c1465, o943) than in the broader vision-and-VLM parent.

## (c1464) Does the best layer for linear probing of image-caption matching also give the best steering success in a vision-language model?
- kind: move
- shown to readers: A mismatch between the best probing layer and the best steering layer is a steering result found only in a vision-language model, so it belongs with the other vision-language steering studies.
- raw reason: The probe-versus-steering layer mismatch is a VLM-only steering result, so it fits better under o480 next to its VLM steering siblings than under the broader vision-and-VLM goal.

## (c1481) Does the model-specific partition of a dedicated feature crosscoder fully isolate the capability added by RL fine-tuning, acting as a sink rather than a filter?
- kind: move
- shown to readers: Testing whether a crosscoder's model-specific partition isolates an added capability, and finding signal leaks into shared features, bears directly on separating new concepts from shifted ones.
- raw reason: The candidate directly tests whether a crosscoder's model-specific partition isolates a newly added capability and finds that signal leaks into shared features, a genuine partial (negative) answer to whether crosscoders can separate new concepts from shifted ones.

## (c1496) Does a cross-sample penalty on co-activation of directionally similar latents reduce feature splitting and absorption in sparse autoencoders for LLM activations without degrading reconstruction?
- kind: move
- shown to readers: A co-activation penalty resembling group-sparsity regularization reduced absorption while keeping reconstruction, partly showing that such structured approaches can mitigate feature absorption.
- raw reason: A structured co-activation penalty, akin to group-sparsity regularization, measurably reduced absorption while preserving reconstruction, which partially answers whether such approaches mitigate absorption.

## (c1497) Do per-sample sparsity objectives (L1 and TopK) favor feature splitting and absorption, and does a cross-sample L2 norm penalty on redundant latent pairs reverse that preference?
- kind: move
- shown to readers: Showing that per-sample sparsity objectives favor feature splitting and absorption supplies one causal link in the explanation that poor training objectives cause splitting.
- raw reason: The candidate shows that per-sample sparsity objectives provably or heuristically favor feature splitting and absorption, which establishes one causal link in the raised explanation (suboptimal objectives cause splitting), so it is a genuine partial answer even though it does not test generalization on answerability.

## (c1511) Does replacing the trained encoder with iterative orthogonal matching pursuit close the amortisation gap of sparse-decoder SAEs on large language models?
- kind: move
- shown to readers: Swapping the encoder for iterative matching pursuit and measuring how far the amortisation gap closes on LLMs partly answers which sparse coding algorithms close it, leaving feature scale open.
- raw reason: Replacing the encoder with iterative matching pursuit and measuring how far the amortisation gap closes on LLMs directly gives a partial answer to which sparse coding algorithms close that gap, though it leaves feature scale open.

## (c1518) Does training a one-hidden-layer ReLU network (50 neurons, 100 sparse inputs, no residual connection) with a fourth-power error loss instead of squared error elicit computation in superposition?
- kind: move
- shown to readers: A no-residual ReLU network with fourth-power loss learns all 100 features and far beats non-superposition baselines, tentatively showing a toy model can compute in superposition.
- raw reason: The later paper directly addresses the raised question: a no-residual toy ReLU network trained with fourth-power loss learns all 100 features and far beats non-superposition baselines, which is a tentative positive answer to whether a toy model doing genuine computation in superposition can be found.

## (c1520) Does conditioning joint top-k end-to-end sparse autoencoder training on an orthogonal Procrustes rotation yield more cross-seed universal features than post-hoc matched independent SAEs in fine-tuned BERT models?
- kind: move
- shown to readers: Procrustes rotation targets rotational ambiguity in shared decoder subspaces, and its gain in cross-seed universal features (in fine-tuned BERT) partly shows how to recover identifiable features.
- raw reason: Aligning seeds with an orthogonal Procrustes rotation directly targets the rotational ambiguity within shared decoder subspaces, and its gain in cross-seed universal features is a partial answer (limited to fine-tuned BERT) to how identifiable individual features can be recovered within reproducible subspaces.

## (c1522) Can a sparse autoencoder feature from a fine-tuned BERT model be validated as encoding a sociolinguistic pattern using minimal counterfactual edits of inputs?
- kind: move
- shown to readers: Minimal counterfactual edits locate where one feature's activation falls off, partly showing how probing with constructed text reveals a feature's activation boundaries.
- raw reason: The candidate's minimal counterfactual edits directly locate where one feature's activation falls off, which partially answers whether probing a feature with constructed non-corpus text reveals its activation boundaries, even though the edits are hand-made rather than model-generated and cover only one feature.

## (c1523) Does adding structured sparsity regularization over attention- and proximity-based patch groups improve visual concept alignment of Top-K sparse autoencoders in a vision-language model without hurting reconstruction?
- kind: move
- shown to readers: Structured group sparsity over patch groups keeps sparsity but changes the penalty form, so it suits the question of how penalty changes affect interpretability, not non-sparsity targets.
- raw reason: Structured group sparsity over patch groups still uses sparsity, with a changed penalty form, so it answers o619's question about how penalty form affects interpretability far better than o8's search for a target other than sparsity; the move adds an eighth child at depth 5, inside the fan-out band and max depth.

## (c1524) Does imposing structured sparsity only on visual tokens improve language-side monosemanticity and cross-modal consistency of shared features in a multimodal sparse autoencoder?
- kind: move
- shown to readers: Restricting structured sparsity to visual tokens changes the sparsity penalty's form and scope, and its effect on language-side monosemanticity fits here, beside the related patch-group sparsity study.
- raw reason: Visual-token-only structured sparsity is a change to the sparsity penalty's form and scope, and its effect on language-side monosemanticity bears on o619's interpretability aim more directly than on o8's non-sparsity targets, and moving it keeps it beside its same-paper sibling c1523 within band and depth limits.

## (c1534) Can the activation of an FFN neuron in GPT-2 and Qwen2.5 models be preserved by a small subset of upstream neuron and attention activations, with all other inputs replaced by their mean?
- kind: move
- shown to readers: Choosing a sparse set of upstream attention and neuron activations that preserves an FFN neuron's output partly answers joint attention-plus-MLP circuit extraction, though only at single-neuron level.
- raw reason: Selecting a sparse joint set of upstream attention and neuron activations that preserves an FFN neuron's output is a partial answer to joint attention-plus-MLP circuit extraction, even though it works at the single-neuron level in modest-sized models.

## (c1547) Does the anisotropy of the external embedding encoder inflate embedding-based monosemanticity scores for sparse autoencoder latents, and is a binarized-activation coherence score less affected?
- kind: move
- shown to readers: Showing embedding-based scores are inflated by encoder anisotropy while a binarized-activation score is less affected partly answers whether more robust estimates reduce similarity-model bias.
- raw reason: The candidate shows that embedding-based scores are inflated in line with the external encoder's anisotropy and that an encoder-free binarized-activation score is less affected, which partly answers whether a more robust estimate reduces sensitivity to similarity-model bias.

## (c1566) Are model orderings of interpretability metrics robust to sparse autoencoder capacity and to the sparsity parameterization (fixed active-feature fraction versus fixed fraction of dictionary width)?
- kind: move
- shown to readers: Concept accessibility and coverage rankings shift with SAE capacity and sparsity parameterization while reconstruction rankings stay stable, partly showing how scale-dependent concept-based metrics are.
- raw reason: The candidate shows that concept accessibility and coverage rankings shift with SAE capacity and sparsity parameterization while reconstruction rankings stay stable, which gives a partial answer on how much concept-based metrics depend on SAE scale.

## (c1576) Can fine-tuning only the nonzero values of sparse factors across all attention and MLP matrices of GPT-2 Small match a sparse-pretrained model in language-model loss and circuit quality with far fewer tokens?
- kind: move
- shown to readers: Fine-tuning only the nonzero sparse-factor values reaches sparse-pretraining loss with under 1% of the tokens, a concrete way to make weight-sparse interpretable models cheaper to train.
- raw reason: Fine-tuning only the nonzero sparse-factor values reaches sparse-pretraining loss with under 1% of the tokens, which is a concrete partial answer to how the training efficiency of intrinsically interpretable (weight-sparse) models can be improved.

## (c1578) Do units from sparse factorization of GPT-2 Small support semantic interpretation, low-side-effect targeted editing, and attention diagnostics?
- kind: move
- shown to readers: An edit along one sparse-factorization unit had fewer side effects than LoRA or random-unit edits, a partial answer on whether parameter-space edits beat other methods (one case only).
- raw reason: The edit along a sparse-factorization unit had lower side effects than LoRA and random-unit controls, a partial answer to whether parameter-space component interventions beat other intervention methods, though it rests on a single illustrative case and omits activation steering.

## (c1580) Do residual-stream write directions from tiled SVD of mlp.down and attn.o in Gemma-2-2B, when steered after post-sublayer RMSNorm, shift output logits in line with their unembedding projection, and how does this vary with depth?
- kind: move
- shown to readers: Steering singular write directions and comparing logit shifts with their unembedding projection gives interventional evidence on their causal effect, though only at the logit level.
- raw reason: Steering SVD-derived singular write directions and checking logit shifts against their unembedding projection is interventional evidence about the causal effect of singular directions, a partial answer to the raised question even though it stops at the logit level.

## (c1594) Is the nonlocality ranking of SAE features stable across text corpora, and how does it vary with layer depth and decoder-vector similarity?
- kind: move
- shown to readers: Fully automated nonlocality scores for SAE features rank them stably across corpora and track layer depth and decoder similarity, showing non-local features can be found without manual labels.
- raw reason: The candidate applies a fully automated nonlocality measure to SAE features and shows its rankings are largely stable across corpora and track depth and decoder similarity, which is a genuine partial answer to whether scalable automated criteria can identify non-local features without manual annotation, even though it is language-model evidence and does not validate against human labels.

## (c1596) Does steering the highest-nonlocality SAE features improve MATH-500 accuracy of reasoning-distilled LLMs more than steering low-nonlocality, random, or token-cue-selected features?
- kind: move
- shown to readers: Like editing taxonomically aligned SAE slots, this compares ways of choosing features to steer against random and token-cue baselines, so it fits among steering-method comparisons.
- raw reason: It compares feature-selection strategies for steering against random and token-cue baselines, paralleling c1937 under o463.

## (c1604) Can a language model be fine-tuned to generate natural-language explanations of unseen sparse autoencoder features from injected decoder directions alone, without activation examples?
- kind: move
- shown to readers: Explaining unseen SAE features from their decoder directions alone, with no activation examples or source tokens, directly tests whether feature meaning can be decoded without them.
- raw reason: The verbalizer explains unseen features from their decoder directions alone, with no activation examples or originating tokens, which is a direct, if proxy-validated, partial answer to whether feature semantics can be decoded without the source tokens.

## (c1610) Does modulating transformer activations by geographic location before a TopK sparse autoencoder improve reconstruction and reduce dead features on weather and climate extreme-event models?
- kind: move
- shown to readers: Modulating activations by location builds a spatial prior into the SAE and improved reconstruction and dead features over a plain TopK SAE on grid-based vision transformer activations.
- raw reason: Location-based modulation builds a spatial prior into the sparse autoencoder and improved reconstruction and dead-feature rates over a plain language-model-style TopK sparse autoencoder on grid-based vision transformer activations, which gives a partial answer to whether spatially biased architectures work better on image-like activations.

## (c1611) Can rule-set similarity between sparse autoencoder features identify feature absorption in models trained on extreme Earth event data?
- kind: move
- shown to readers: It offers a label-free way to score feature absorption outside language, where first-letter-style probes are unavailable, though tested only on Earth-event models.
- raw reason: The candidate gives a working, label-free way to score feature absorption in a non-language domain, which partly answers how absorption can be measured where first-letter-style probes are unavailable, even though it was tested on Earth-event models rather than general vision representations.

## (c1612) Can the potential communication channels between all attention heads, MLP neurons and interface matrices of a transformer be charted from the model weights alone, and how are they distributed relative to chance?
- kind: move
- shown to readers: Mapping chance-calibrated, input-independent composition between components across layers from weights alone is a step toward weight-based cross-layer circuits.
- raw reason: Charting chance-calibrated, input-independent composition between components across layers from weights alone partly answers whether weight-based cross-layer circuits can be built, though it connects components rather than unsupervised subspaces.

## (c1614) When during training do super-coupled and avoidant head pairs emerge in Pythia models, and does a randomly initialized model sit at chance?
- kind: move
- shown to readers: Tracking when head pairs with strong or avoided key/query composition emerge during Pythia pretraining shows how multi-head circuit structure develops over training.
- raw reason: K- and Q-composition between head pairs is multi-head circuit structure, so tracking when coupling and avoidance emerge during Pythia pretraining partly answers how distributed circuits evolve over training.

## (c1616) Does adversarial training reduce superposition in toy autoencoder models by making them represent fewer features than standard training, across moderate-to-high sparsity levels?
- kind: move
- shown to readers: Adversarial training preferentially dropped high-interference features in toy models, direct though setting-limited evidence that feature interference drives adversarial vulnerability.
- raw reason: Adversarial training preferentially dropped high-interference features in toy models, which is direct but setting-limited evidence that feature interference drives the vulnerability and so bears on the raised question.

## (c1621) Can functional interchangeability of cross-language sparse autoencoder features be measured by patching shared feature values between languages and computing KL divergence of next-token outputs?
- kind: move
- shown to readers: Patching shared SAE feature values between languages and measuring next-token KL divergence gives a causal measure of what features do; its controls behaved as predicted.
- raw reason: Patching shared SAE feature values and measuring the KL divergence of next-token outputs is a causal metric of what features do in the computation. Its controls behaved as a functional meaning would predict, so it gives a partial answer to how computational significance can be quantified.

## (c1632) Does making routed feed-forward experts read the full input but write to fixed, disjoint output coordinates make native output coordinates more interpretable than in dense or standard mixture-of-experts layers?
- kind: move
- shown to readers: Experts writing to fixed, disjoint output coordinates beat standard MoE and dense layers on coordinate specificity, and the gain vanishes under rotation, pointing to an architectural factor.
- raw reason: The candidate shows that having MoE experts write to fixed, disjoint output coordinates raises coordinate specificity above both standard MoE and dense layers, and that the gain disappears under rotation, so it identifies an architectural factor that favors monosemanticity in MoE-style layers.

## (c1633) Does a language model whose feed-forward experts write to disjoint output coordinates reach similar next-token cross-entropy to a dense model at matched active compute, and how does it compare with standard mixture-of-experts?
- kind: move
- shown to readers: A disjoint-write expert model matches dense cross-entropy at matched active compute and keeps 97.7% of dense throughput, showing interpretable-by-design models can approach dense efficiency.
- raw reason: An interpretable-by-design disjoint-write expert architecture matches dense cross-entropy at matched active compute and keeps 97.7% of dense throughput, which partially answers whether such models can match dense efficiency, even though it leaves optimization stability unaddressed.

## (c1641) Do aggregate reconstruction metrics of a sparse autoencoder fail to reveal damage to its feature-level and causal-intervention behavior after LLM pruning?
- kind: move
- shown to readers: After pruning, aggregate reconstruction scores stay high while causal-intervention scores collapse, showing reconstruction fidelity does not track relevance to downstream interventions.
- raw reason: After pruning, aggregate reconstruction (KL) scores stay high while causal-intervention scores collapse, so it partly answers the raised question by showing reconstruction fidelity fails to track downstream intervention relevance.

## (c1642) Do block-sparse featurizers still split a single manifold feature across multiple blocks on synthetic data with independently firing features, and is this sensitive to dictionary size or sparsity?
- kind: move
- shown to readers: A synthetic testbed with manifold-valued features exposes a concrete failure of sparse featurizers, manifold splitting, extending synthetic benchmarks beyond linear features.
- raw reason: The candidate builds and uses a synthetic testbed with non-linear, manifold-valued features to evaluate sparse featurizers and finds a concrete failure mode (manifold splitting), which partially answers whether synthetic benchmarks can extend beyond the linear hypothesis, even though it does not cover softmax polytopes.

## (c1643) Does a block-sparse featurizer recover curved feature manifolds better than a parameter-matched SAE with post-hoc manifold grouping, on both independent and correlated synthetic data?
- kind: move
- shown to readers: Block-sparse featurizers learn curved feature manifolds from data and recover ground truth better than post-hoc grouping, suggesting a way to learn a feature's metric space (synthetic data only).
- raw reason: The block-sparse featurizer learns curved feature manifolds directly from data and recovers ground-truth structure better than post-hoc grouping, which narrows how a learned metric space could be obtained, though only on synthetic data.

## (c1647) Can block-sparse crosscoders be built to find shared and model-specific features between two models without merging unrelated features into one block?
- kind: move
- shown to readers: Pre-partitioning crosscoder blocks into shared and model-specific pools better separates model-specific features, tested on structurally distinct DINO and CLIP, though real-data results are weak.
- raw reason: Pre-partitioning crosscoder blocks into shared and model-specific pools is a concrete crosscoder modification that better separates model-specific features, and it is tested on DINO versus CLIP, two structurally distinct models, so it partially answers the raised question despite weak real-data results.

## (c1652) When does a dictionary with more features than neurons let a ReLU of the Gram matrix times a sparse binary vector, plus a bias, recover the vector's support for every vector up to a given sparsity?
- kind: move
- shown to readers: An exact condition for when a tied ReLU SAE-style encoder recovers supports in overcomplete settings bounds which superposition regimes are learnable at all.
- raw reason: The candidate gives an exact condition for when a tied ReLU SAE-style encoder can recover supports in overcomplete settings, which bounds which superposition regimes are achievable at all and so partly answers which regimes beyond the theory are learnable.

## (c1660) Can hidden states of recurrent sequence models and of language and embedding models on fixed subject-verb-object sentences be approximated by tensor product representations of filler-role bindings?
- kind: move
- shown to readers: Hidden states of trained networks fit filler-role tensor-product bindings well, a scheme that keeps relational structure unlike plain summation, though shown on sentences, not visual objects.
- raw reason: The candidate shows that trained networks' hidden states are well approximated by tensor-product filler-role bindings, a binding scheme other than plain summation that keeps relational structure, so it partially answers the raised question even though its evidence comes from linguistic rather than visual objects.

## (c1665) Can sparse autoencoder features of a six-layer Mamba trained on S&P 500 stock data recover market regimes better than baselines once label-defining inputs and auxiliary supervision are removed?
- kind: move
- shown to readers: Recovering market regimes from a financial Mamba's sparse autoencoder features sits with the other Mamba studies on state-space models, a closer fit than a broad question about other model families.
- raw reason: Regime recovery by SAE features of a financial Mamba belongs with c1670 and c1671 under the state-space aspect of o1113, a better home than the broad o23.

## (c1684) Do latents of a shared sparse autoencoder dictionary trained across four language models get selected by the same models, fire with correlated magnitudes, and carry the same meaning across those models?
- kind: move
- shown to readers: It directly measures whether latents are shared, co-active and equivalent in meaning across four language models, which partly answers how universal sparse autoencoder features are across models.
- raw reason: The candidate directly measures whether SAE latents are shared, co-activated and semantically equivalent across four language models, so it partially answers how universal SAE features are across models.

## (c1694) At what stage of training does adjacent-layer correction emerge in language models: at initialization, during pretraining, or during post-training?
- kind: move
- shown to readers: Adjacent-layer correction is a motif spanning layers, and tracing when it emerges during pretraining shows how distributed computation evolves over training and across layers.
- raw reason: Adjacent-layer correction is a cross-layer computational motif, and showing it emerges between middle-layer neighbours partway through OLMo pretraining directly addresses how distributed computation evolves over pretraining and across layers.

## (c1698) Can cross-layer transcoders be adapted to vision transformers to recover faithful input-invariant (global) and input-specific (instance) concept circuits?
- kind: move
- shown to readers: It tests how faithfully cross-layer transcoder circuits in vision transformers predict intervention effects, partly answering the faithfulness question, though its baseline is sparse autoencoder circuits.
- raw reason: It ablates CLT-derived circuits and measures how faithfully they predict the effect of those interventions on accuracy, so it partially answers the raised question even though its baseline is SAE circuits rather than random replacements.

## (c1699) Can spurious correlations learned by a pretrained vision transformer be discovered automatically, without human annotation or domain knowledge, from feature interaction weights and co-activation statistics?
- kind: move
- shown to readers: Automatically flagging spurious shortcuts in a vision transformer is a debugging use of latents, so it sits beside other work on finding spurious correlations with sparse autoencoders.
- raw reason: Automatically flagging spurious shortcuts in a vision transformer is a debugging use of latents, so it fits o603's spurious-feature debugging aspect beside c2115 and c843 better than the broader steering and detection goal.

## (c1711) Can triples of a residual-state feature, an MLP-update feature and a target feature be discovered from SAE activation statistics and validated by ablating the decoded update feature?
- kind: move
- shown to readers: Finding state, update and target feature triples from activation statistics and validating them by ablation is a many-to-many causal way to capture feature changes across layers without one-to-one matching.
- raw reason: Discovering state–update–target triples from activation statistics and validating them by ablation is a concrete many-to-many causal method for capturing cross-layer feature transitions without one-to-one matching.

## (c1718) Does training a vision transformer with a topographic weight-smoothness loss make spatially clustered high-activation units more causally sufficient for class prediction than random unit sets?
- kind: move
- shown to readers: It tests a locality-promoting training objective in a vision transformer, reporting an interpretability gain at a 1.6-point accuracy cost, which partly addresses whether such objectives avoid losing capability.
- raw reason: The candidate tests a locality-promoting training objective in a vision transformer and reports an interpretability-related gain, a 1.6-point accuracy cost and no gain in per-neuron selectivity, which partly answers whether such objectives can close the gap without losing capability.

## (c1727) Are part-of-speech categories encoded by compact groups of sparse autoencoder latents rather than by single latents, in LLaMA-3-8B layer 30 activations on English text?
- kind: move
- shown to readers: Finding that part-of-speech categories are carried by compact groups of latents, of varying size, rather than single latents partly answers whether the group is the right unit of analysis.
- raw reason: Part-of-speech categories are encoded by compact groups of latents whose size varies by category, not by single latents, which partly answers whether the group is the right unit of analysis.

## (c1728) Do part-of-speech latent groups found on training text stay active on held-out text and on controlled minimal sentences, and are they specific to their target category?
- kind: move
- shown to readers: Checking whether part-of-speech latent groups persist on held-out text, stay category-specific and overlap additively asks whether feature groups are coherent and reflect how the data is organised.
- raw reason: Testing whether part-of-speech latent groups persist on held-out text, stay category-specific and overlap additively directly addresses whether feature groups are coherent and reflect data organisation, so o1123 is clearly a better home than the broader geometry goal o9.

## (c1730) Can a contrastive sparse autoencoder trained on augmented views of a target support author-level unlearning on TOFU that beats NMF and standard SAE interventions and rivals Gradient Difference and RMU?
- kind: move
- shown to readers: A contrastive autoencoder trained on a user-chosen target and then used to unlearn it joins unsupervised feature discovery with user-directed control, though only for the unlearning form of control.
- raw reason: A contrastive SAE trained on views of a user-specified target and then used to unlearn that target combines unsupervised feature discovery with user-directed concept control, and its competitive TOFU results partly answer the raised question, even though it covers only the unlearning form of control.

## (c1743) Can one sparse autoencoder dictionary shared across several U-Net attention blocks and all denoising steps of SDXL reconstruct residual activations as well as separate per-block sparse autoencoders, at lower parameter cost?
- kind: move
- shown to readers: One dictionary shared across SDXL blocks and all denoising steps directly tests linking components and steps in a larger multi-step diffusion model, with both its benefit and its instability reported.
- raw reason: A single crosscoder-like dictionary shared across SDXL blocks and all 50 denoising steps directly tests linking components and steps in a larger multi-step model, and the answer reports both its benefit and its instability.

## (c1748) Does adversarial training make GPT-2 Small residual-stream activations more decomposable by sparse autoencoders and reduce the number of SAE features engaged in task attribution?
- kind: move
- shown to readers: Raising adversarial strength made GPT-2 Small activations easier to decompose with fewer features engaged, partly showing polysemanticity can be reduced in a controlled way.
- raw reason: Across an adversarial-strength sweep, the candidate shows that dialing up robustness makes GPT-2 Small activations more SAE-decomposable, with lower reconstruction error and fewer engaged features, a genuine partial answer on controllably reducing polysemanticity, though it leaves the preservation of critical representations open.

## (c1749) How do architectural constraints on sparse autoencoders (tied weights, normalization, bias, encoder gain, untied encoder) shape interference among co-active features in language-model activations?
- kind: move
- shown to readers: Showing that autoencoder architecture choices control overlap among co-active features bears on the lobe structure, so part of the learned geometry depends on the autoencoder itself.
- raw reason: Showing that SAE architectural choices control overlap among co-active features bears directly on whether co-occurring features cluster spatially (the lobe structure), so the learned geometry is shown to depend partly on the SAE, which is a genuine partial cause.

## (c1759) Can sparse autoencoder training recover feature parent–child graphs allowing zero, one or multiple parents more reliably than single-parent tree SAEs and post-hoc graph baselines, in a toy model and LLM activations?
- kind: move
- shown to readers: Recovering parent–child graphs with zero, one or several parents beats single-parent trees, partial evidence that flexible hierarchies outperform rigid ones; such graphs also allow variable-depth paths.
- raw reason: Recovering parent–child graphs with zero, one or multiple parents more reliably than single-parent tree SAEs is partial evidence that more flexible hierarchy structures beat rigid ones; such graphs also implicitly permit variable-depth paths, even though depth is not varied directly.

## (c1760) Do SAE features trained with a recovered feature-graph signal give stronger feature addition and ablation causal effects than conventionally trained SAE features on first-letter concepts in Gemma-2-2B?
- kind: move
- shown to readers: A training signal guided by feature structure increases the steering and ablation effects of the learned features, partly showing controllability can be built in during training rather than left to later selection.
- raw reason: A structure-guided training signal measurably increases the steering and ablation effects of the features it learns, which partially answers whether training objectives can build in controllability rather than leaving it to selection afterwards.

## (c1762) Does on-policy distillation of a small reasoning student from a stronger teacher create new features or transfer the teacher's own features, or does it only reweight features the student already shares?
- kind: move
- shown to readers: Finding that on-policy distillation creates no model-exclusive features and only reweights shared ones rules out one training route as a source of exclusive features.
- raw reason: The candidate finds that on-policy distillation from a stronger teacher creates no model-exclusive features and only reweights shared ones, which rules out one training route as a source and so partially answers the later-raised question about where exclusive features come from.

## (c1766) Can a crosscoder readout track how training changes a model checkpoint's use of each shared feature, including checkpoints the crosscoder was never trained on?
- kind: move
- shown to readers: Tracking how training changes a checkpoint's use of shared features fits the work on reading feature timings from pretraining checkpoints, beside other crosscoder studies across checkpoints.
- raw reason: The question asks how a checkpoint's use of shared features changes over training, which partly answers o639's aim of reading feature timings from checkpoints and sits naturally beside the crosscoder siblings c539 and c547, whereas its tie to cross-model transfer under o1126 rests only on checkpoints loosely 'differing in training', so o639 is clearly the better home despite saved links.

## (c1768) Can an LLM-based autointerpretability score be adapted to vision SAEs via patch captions, and does it align with human judgments of concept quality?
- kind: move
- shown to readers: Generating patch captions and scoring them with an LLM, checked against human judgments, shows concept quality can be assessed with less reliance on hand-made attribute annotations.
- raw reason: Replacing manual concept annotations with automatically generated patch captions and LLM scoring, and showing the scores correlate with human judgments, is a genuine (if small-sample) partial answer to whether concept-quality evaluation can depend less on curated annotations.

## (c1774) Does increasing hidden width drive a transition from partial to full feature representation in the toy model of superposition with many uniformly firing sparse features?
- kind: move
- shown to readers: The toy model, where the share of represented features rises to full at a critical width, speaks directly to how many directions a network can learn as width grows.
- raw reason: The toy-model result that the fraction of represented features rises to one at a critical width partly answers, for the width dimension, how many directions an architecture actually learns.

## (c1775) How do the number of active features per input and the width set the critical width and loss scaling in the toy model of superposition with uniform feature frequencies?
- kind: move
- shown to readers: Finding that critical width grows roughly linearly with the mean number of active features gives a width-based bound on how many features a model can effectively learn.
- raw reason: Showing that the critical width grows roughly linearly with the mean number of active features gives a quantitative, width-dependent bound on effective feature capacity, which partly answers the raised question even without depth or attention.

## (c1778) Can jointly learning sparse activation features and weight components, with a local reconstruction loss at the target matrix, yield interpretable, diverse, causally editable parameter decompositions in pretrained LLMs?
- kind: move
- shown to readers: A per-matrix joint objective makes parameter decomposition workable on real models such as GPT-2 small, Gemma-2-2B and Qwen-3-8B, addressing whether it can scale beyond toy networks.
- raw reason: A local, per-matrix joint objective is a way to make parameter decomposition tractable, and it produced usable decompositions in GPT-2 small, Gemma-2-2B and Qwen-3-8B where the prior method failed, which directly partly answers whether decomposition can reach non-toy networks.

## (c1782) Does constraining most transformer weights to zero yield smaller, more interpretable task-specific circuits than dense transformers of comparable pretraining loss, on simple Python next-token tasks?
- kind: move
- shown to readers: Sparse-weight training from scratch yields much smaller circuits than dense models at matched loss, which tests the same claim, though here in language models rather than vision transformers.
- raw reason: The candidate shows that transformers trained from scratch with sparse weights yield circuits about 16 times smaller than dense models at matched loss, which partly answers the raised question's core claim, though only in language models and without a direct comparison to pruning or to vision transformers.

## (c1787) When features are linearly represented, under what conditions do singular vectors of an attention head's query-key matrix align with those features, in toy models and in theory?
- kind: move
- shown to readers: Showing when query-key singular vectors align with the features driving attention offers a concrete way to separate superposed features inside attention heads.
- raw reason: Showing that query-key singular vectors align with the features that drive attention, up to bounded interference, gives a concrete basis for separating superposed features in attention, which partially answers how attention superposition can be addressed.

## (c1788) Does attention decompose sparsely in the singular vector basis of attention heads in real language models (GPT-2, Pythia), as predicted if singular vectors align with features?
- kind: move
- shown to readers: Finding that attention in real GPT-2 and Pythia heads is sparse in the singular-vector basis shows attention can be decomposed despite superposition.
- raw reason: Evidence that attention in real GPT-2 and Pythia heads becomes sparse in the singular-vector basis shows that attention can be decomposed despite superposition, a partial answer to the raised question.

## (c1792) Can aligning sparse autoencoders trained on pitch-shifted views of audio recover ordered feature orbits for chords, keys and melodic patterns in music foundation model representations?
- kind: move
- shown to readers: Aligned sparse autoencoders on pitch-shifted audio recover whole ordered rings and chains of features as single units, a direct case of featurizing geometric objects, though in one domain.
- raw reason: Aligned SAEs trained on pitch-shifted views are a featurization method that recovers ordered orbits (12-feature rings and chains) as coherent geometric units, which partially answers whether manifold-like objects can be featurized directly, though only in one domain.

## (c1795) Does linear recoverability of tonic and dominant key information from music model representations imply that sparse autoencoders will find them as explicit concepts?
- kind: move
- shown to readers: Showing that linear probes can recover key information that sparse autoencoders fail to surface as explicit features favors a dictionary-learning explanation for weaker sparse-feature probing.
- raw reason: Though from music models rather than microscopy, the candidate shows that linear probes can recover information that SAEs fail to surface as explicit features, which is a genuine partial answer favoring the dictionary-learning explanation over lack of linear representation for why sparse-feature probing drops.

## (c1806) Can known class labels be used during sparse autoencoder training to learn a class-annotated dictionary whose feature-class associations generalize to held-out data, without post-hoc probing?
- kind: move
- shown to readers: Using known class labels during sparse autoencoder training ties latents to intended concepts, so it fits with work on label supervision in the training objective.
- raw reason: A label-agreement term that uses known class labels during SAE training is a direct case of label supervision binding latents to intended concepts, so o616 is clearly the better home.

## (c1809) What is the reconstruction cost of adding a class-agreement objective to a sparse autoencoder at matched sparsity, compared with other SAE architectures?
- kind: move
- shown to readers: Measuring how much reconstruction quality a class-agreement objective costs at matched sparsity speaks directly to adding concept supervision without losing fidelity.
- raw reason: Measuring the reconstruction cost of a class-agreement supervision objective at matched sparsity directly answers o1073's aim of adding concept supervision without losing fidelity, and it sits beside c2242 under the parent's 'quantifying the cost of supervision' aspect; under o5's general error-reduction goal it was only tangential, so the move fits clearly better and stays within max depth and the fan-out band.

## (c1813) Do features from a sparse autoencoder trained on gradient-selected layer states steer language model outputs in the expected direction on helpful versus harmful behavior?
- kind: move
- shown to readers: Comparing how features from one sparse autoencoder variant steer helpful versus harmful behavior against other methods fits the question of how well sparse latents steer outputs.
- raw reason: It compares the steering effect of an SAE variant with other SAE methods on helpful versus harmful behaviour, which belongs under the steering-comparison goal.

## (c1823) Does an iterative natural-gradient sparse autoencoder give better sparse-probing and feature-intervention scores than amortized SAEs on Gemma-2-2B layer-12 activations, and how does this change with dictionary width and training data?
- kind: move
- shown to readers: Probing and disentanglement scores that keep improving with width for the iterative autoencoder, while amortized ones plateau, show the best dictionary size depends on the method.
- raw reason: On one Gemma-2-2B layer, probing and disentanglement scores keep improving with width for the iterative SAE while amortized SAEs plateau, which partially answers which dictionary size suits probing and shows the answer depends on the SAE method.

## (c1825) Does a routing organisation learned on LibriSpeech with a sparse autoencoder over SPEAR features persist on MSP-Podcast without retraining the sparse autoencoder?
- kind: move
- shown to readers: Applying a frozen autoencoder learned on LibriSpeech to MSP-Podcast measures how well sparse coding holds up under an input domain shift, finding only partial persistence.
- raw reason: Applying a frozen SAE learned on LibriSpeech to MSP-Podcast measures performance under an input domain shift and finds only partial persistence.

## (c1828) Does subtracting an affine speaker component from WavLM features remove speaker information as selectively as routed sparse autoencoder representations?
- kind: move
- shown to readers: Comparing routed sparse autoencoder representations with subtracting an affine speaker component is a concept-erasure test against a non-decomposition baseline.
- raw reason: Selectively removing speaker information with routed SAE representations versus an affine-subtraction baseline is concept erasure against a non-decomposition method, so it fits o467's erasure comparison better than the generic downstream-use goal.

## (c1833) Does computing a Boolean conjunction directly from a superposed random code need more dimensions than recovering every individual feature from the same code, with the same dictionary, input law and error criterion?
- kind: move
- shown to readers: A single threshold layer can compute feature conjunctions straight from a superposed code at a measured extra dimension cost, partly showing how layers do more than read out features.
- raw reason: The raised question asks how layers do more than probe individual features, and the candidate shows that a single threshold layer can compute feature conjunctions directly from a superposed code at a quantified extra dimensional cost, which is a genuine partial answer even though the multi-layer part stays open.

## (c1836) Does the leading exponent of the one-gate error probability for midpoint pairwise conjunction hold for non-Gaussian dictionary entries?
- kind: move
- shown to readers: Extending the midpoint-conjunction error exponent beyond Gaussian dictionaries sits with other work on how many dimensions threshold-layer computation needs and how accurate it is.
- raw reason: Extending the midpoint-conjunction error exponent beyond Gaussian dictionaries belongs with the threshold-layer dimension and error cluster (c1832, c1834, c1835) under o620.

## (c1837) Is a random linear dictionary the reason pairwise conjunctions over sparse features need on the order of k log m dimensions, or can unrestricted nonlinear encodings do better?
- kind: move
- shown to readers: Contrasting the k log m dimension cost of random linear dictionaries with the order-k cost of nonlinear encodings bounds what limits computation on superposed features.
- raw reason: Separating the k log m cost of linear random dictionaries from the order-k cost of nonlinear encodings directly bounds what limits computation on superposed features, so o620 is clearly the better place.

## (c1838) Can the success probability and expected error count of a threshold layer on a Gaussian dictionary be sampled exactly at extremely large dictionary sizes without constructing the dictionary?
- kind: move
- shown to readers: An exact sampler for how reliably a threshold layer works on a Gaussian dictionary fits the existing work on what limits the accuracy of computing on superposed features.
- raw reason: An exact sampler for threshold-layer reliability on Gaussian dictionaries serves the same threshold-layer error-limit line already gathered under o620.

## (c1843) Do neural networks that lack unit-level modularity still contain functionally independent linear subspaces, shown by double dissociation or selective separation, in RNNs, vision models and language models?
- kind: move
- shown to readers: Learned orthogonal or invertible decompositions pull apart functions mixed within units, partly showing other kinds of polysemanticity can be disentangled by a different method.
- raw reason: Learned orthogonal or invertible decompositions recover separate functional subspaces in units that mix functions, which partly answers whether other kinds of unit-level mixing can be disentangled by a method other than class-dependent preceding-layer relevance.

## (c1859) Does a small language model with TopK-sparse MLP layers have more interpretable, monosemantic neurons and compact circuits than a loss-matched dense transformer, when trained on TinyStories?
- kind: move
- shown to readers: Building TopK sparsity into a small model's MLPs gives more interpretable neurons and compact circuits than a dense model, partly showing sparsification can preserve interpretability.
- raw reason: Building TopK activation sparsity into the MLPs gives measurably more interpretable neurons and compact circuits than a loss-matched dense model, so it partly answers whether a sparsification design can preserve interpretability, though it leaves neuron death unmeasured.

## (c1860) Do Transcoders recover a sparse MLP's true neuron vectors more faithfully than sparse autoencoders trained on the MLP output, in a language model with known neuron basis?
- kind: move
- shown to readers: Building a sparse transformer with known MLP neurons lets Transcoders and SAEs be scored on recovering the true vectors, partly answering how to build a test with known features.
- raw reason: The candidate builds a trained sparse transformer whose MLP neuron basis is known by construction and measures how well Transcoders and SAEs recover those true vectors, which partly answers the raised construction question even though it leaves surface-form cue controls unaddressed.

## (c1867) Does one-to-one feature reproducibility of sparse autoencoders, measured against a 500M-token reference, keep improving as training activation data grows from 5M to 50M tokens?
- kind: move
- shown to readers: Reproducibility of features keeps rising with more training data at a fixed dictionary size, pointing to optimization or under-training rather than capacity as the source of instability.
- raw reason: Feature reproducibility on real model activations keeps rising with training data at fixed dictionary size, which is direct evidence that much of the instability comes from under-training or optimization rather than limited capacity.

## (c1870) Under what conditions does a sparse autoencoder trained on a random subsample of activations recover the same one-to-one feature system as one trained on the full data?
- kind: move
- shown to readers: It spells out when sparse autoencoders trained on different data recover the same feature system, which bears directly on theoretical guarantees of feature consistency.
- raw reason: It states the conditions under which SAEs trained on different data recover the same feature system, which directly bears on theoretical guarantees of feature consistency.

## (c1880) Can a small transformer language model's parameters be decomposed into simple subcomponents, few of them active per input, that preserve output even when the other subcomponents are ablated, including adversarially?
- kind: move
- shown to readers: Splitting a transformer's parameters into sparsely active subcomponents that survive ablation of the others directly targets weight-superposition interference, though in one model only.
- raw reason: Decomposing a transformer's parameters into sparsely active subcomponents that survive ablation of the others directly addresses weight-superposition interference, though only in one model and with limited adversarial robustness.

## (c1885) Can editing a single parameter subcomponent make a language model predict surprised-face emoticons with fewer off-target effects than LoRA adapters?
- kind: move
- shown to readers: Editing one parameter subcomponent is a subnetwork-style intervention, and its comparison with LoRA partly tells whether such edits beat other methods, though not activation steering.
- raw reason: Editing one parameter subcomponent's direction is a parameter-space subnetwork intervention, and its comparison with LoRA (which beat it given enough data) partly answers whether such interventions outperform other methods, though it does not cover activation steering.

## (c1894) Under what dictionary sizes and atom-frequency imbalance do SAE variants recover ground-truth dictionaries and coefficients from synthetic sparse data, and does per-sample sparse coding improve recovery?
- kind: move
- shown to readers: Per-sample sparse coding recovers ground truth where SAE encoders fail, pointing to optimization over capacity as the cause of instability, though only on synthetic data.
- raw reason: Per-sample sparse coding recovers ground truth at the same dictionary sizes where SAE encoders fail, so the result points to optimization rather than capacity, though only on synthetic data, which still narrows the raised question.

## (c1899) Does adding or removing SAE-feature directions associated with variable roles change role-related behavior in generated code while preserving functional correctness on MBPP?
- kind: move
- shown to readers: A steering test against random directions, with its correctness cost measured, shows when SAE steering trails baselines, so it fits the steering-comparison topic.
- raw reason: A controlled null steering result against random directions, with a correctness cost measured, informs when SAE steering trails baselines, so o463 is the more precise home.

## (c1901) Does adding a differentiable Gini-based perturbation-imbalance penalty to sparse autoencoder training lift weak perturbation responses and reduce response imbalance in GPT-2, Gemma 2 and Qwen 2.5?
- kind: move
- shown to readers: A differentiable Gini penalty changes the training objective so weakly responding distinctions get a responsive latent, placing it with other objective changes for rare concepts.
- raw reason: A differentiable Gini penalty is a change to the training objective that gives weakly-responding distinctions a responsive latent, so it belongs beside tilted ERM and contrastive losses under o560 rather than at the broad o12 level.

## (c1902) Do standard L1, JumpReLU and minimum description length sparse autoencoder objectives reduce perturbation-response imbalance in GPT-2, Gemma 2 and Qwen 2.5?
- kind: move
- shown to readers: The negative result that L1, JumpReLU and MDL objectives leave blind spots unchanged narrows which objective changes can help rare concepts get dedicated latents.
- raw reason: The negative result that L1, JumpReLU and MDL objectives leave blind spots unchanged narrows which objective changes can work, so it is a genuine partial answer to o560's objective-change goal and sits better there than under o12.

## (c1906) What fraction of active features in open-source MLP transcoders have encoder and decoder weights strongly aligned with a single MLP neuron, and how does this vary with layer, model size and width?
- kind: move
- shown to readers: Counting features whose encoder and decoder weights match a single MLP neuron shows how much of a transcoder is demonstrably anchored in the original module.
- raw reason: Features whose encoder and decoder weights match a single MLP neuron are directly anchored in the original module, so measuring how many there are (a small dictionary share but most late-layer activations) narrows how much of a transcoder is demonstrably faithful.

## (c1907) Are the transcoder features that match the MLP's first-order computation, recur across random seeds and move away from random initialization mainly those aligned with individual neurons?
- kind: move
- shown to readers: Checking transcoder features against the MLP's first-order computation, seeds and initialization partly tests whether they are faithful or invented by the proxy.
- raw reason: The candidate checks transcoder features against the MLP's Jacobian, across seeds and against initialization, and finds that non-neuron features stay near initialization; this partly answers whether transcoder features are faithful or invented by the proxy.

## (c1910) Are transcoder features matching previously studied behaviors, such as line-length tracking and base-10 addition, aligned with individual MLP neurons?
- kind: move
- shown to readers: Features for known behaviors track single MLP neurons and are causally needed for them, direct evidence that these transcoder features reflect the original module.
- raw reason: The candidate shows that features for known behaviors track single MLP neurons and are causally necessary for those behaviors, which is direct evidence that these transcoder features reflect the original module rather than proxy inventions.

## (c1924) Does a grouped implementation of expert-addressed dictionaries train faster than a wide rank-addressed dictionary with the same stored features, despite scoring far fewer candidates?
- kind: move
- shown to readers: Expert-addressed dictionaries cut encoder candidates sixteenfold yet gave no measured speedup, showing the theoretical savings did not appear in training time.
- raw reason: The expert-addressed dictionaries are an expert structure that cut encoder candidates sixteenfold yet gave no measured speedup, a negative partial answer showing that the theoretical savings did not appear in wall-clock time.

## (c1928) Which information routes and attention heads carry visual evidence to the answer in vision-language models, as tested by attention knockout and controlled path patching?
- kind: move
- shown to readers: Attention knockout and path patching on one LLaVA input show which image-to-question routes actually carry visual evidence, a narrow per-input answer about which channels carry traffic.
- raw reason: Attention knockout and path patching on a specific LLaVA-1.5-7B input show which image-to-question routes actually carry visual evidence. That is a genuine, if narrow, per-input answer to which permitted channels carry traffic.

## (c1936) Does a stack of sparse autoencoders trained with a taxonomic alignment loss read out concepts and their hypernyms more accurately than flat or unsupervised baselines, including for abstract concepts not queried in training?
- kind: move
- shown to readers: A taxonomy-aligned autoencoder stack reads out concepts and hypernyms better than flat baselines, partly answering whether structured dictionaries represent concept hierarchies better.
- raw reason: A taxonomy-aligned SAE stack read out concepts and hypernyms of human taxonomies better than flat baselines, which is a direct partial answer to whether structured SAEs represent concept hierarchies better.

## (c1938) Can a sparse autoencoder stack supervised only on terminal concepts place concepts never seen in training under the correct hypernyms?
- kind: move
- shown to readers: Whether unseen concepts land under the correct hypernyms checks a learned hierarchy's parent-child organisation, so it sits with other work on learning and validating feature hierarchies.
- raw reason: Whether a learned hierarchy places unseen concepts under the correct hypernyms directly validates parent-child organisation, so the question belongs with its hierarchy-SAE peers under o548, where it bears on the tension with c1372, rather than sitting loose under the broader o1124.

## (c1940) Can cross-seed stability of TopK sparse autoencoder features be predicted from cheap statistics of a single training run, beyond what activation frequency alone gives?
- kind: move
- shown to readers: Predicting which features recur across seeds from cheap single-run statistics could replace repeated retraining and selection, partly answering how to find core features more efficiently.
- raw reason: Predicting cross-seed stability from cheap single-run statistics (AUROC 0.869) offers a cheaper substitute for the repeated retrain-and-select loop, so it partly answers whether core features can be found more efficiently.

## (c1941) Is a feature's local crowding in the decoder dictionary (similarity to its nearest neighbors) predictive of whether the feature recurs across seeds in TopK sparse autoencoders?
- kind: move
- shown to readers: Crowding among a feature's nearest decoder neighbors, read from one trained model, predicts cross-seed recurrence, a cheap selection signal for finding useful core features.
- raw reason: Decoder neighbor crowding is read from one trained SAE and predicts cross-seed recurrence (AUROC 0.816), which is a concrete cheap selection signal that partly answers the raised question.

## (c1943) Does a stability classifier fitted on a small model's sparse autoencoder transfer to larger models of the same family and to a different model family?
- kind: move
- shown to readers: A stability classifier that transfers to larger and different models avoids labeling features with multiple seeds on the target, further cutting the cost of finding reproducible features.
- raw reason: Transferring a stability classifier from a small model to larger and different models avoids multi-seed labeling on the target, so it further reduces the cost of identifying reproducible features, with a stated caveat about re-standardization.

## (c1956) How much of a TopK SAE attribution graph transfers between SAEs trained with different seeds through sparse combinations of features, and where is the lost part?
- kind: move
- shown to readers: Measuring how much of an attribution graph carries across seeds via sparse combinations shows how much instability shared-subspace recombination explains, and that it is not all of it.
- raw reason: Sparse cross-seed maps recover 0.57 of the graph against 0.22 for one-to-one matching, and the remaining loss is localized near the selection cutoff, so the answer directly measures how much instability recombination within shared subspaces explains and shows it is not all of it.

## (c2003) In sparse autoencoders trained on language-model residual streams dominated by massive activations, are the features with the largest ablation importance less reproducible across training seeds than typical features?
- kind: move
- shown to readers: Unstable high-importance features appear to be seed-specific features rebuilding one dominant shared direction, a case of basis ambiguity that depends on massive-activation dominance.
- raw reason: The finding that unstable high-importance features are seed-specific features jointly rebuilding one dominant shared direction is a concrete case of basis ambiguity within a low-rank subspace, and its dependence on massive-activation dominance narrows when that explanation applies, so it partially answers the raised question.

## (c2005) Does the lack of an activation-magnitude penalty in the TopK sparsity objective cause seed-dependent features that rebuild the dominant principal component?
- kind: move
- shown to readers: Linking seed-dependent features to a dominant principal component and the missing magnitude penalty shows how sparsity design must handle differing activation statistics to stay consistent.
- raw reason: The finding ties seed-inconsistency to a specific activation-statistics regime (a dominant principal component) and shows that the sparsity objective's magnitude penalty fixes it, which narrows how an SAE design must handle differing activation statistics to stay consistent, even though the fix is not adaptive.

## (c2013) Can a staged visual analytics workflow, using agreement among independent LLM explanations and scores plus active-learning label propagation, let experts diagnose and attribute failures across all 16,384 SAE features of one model layer?
- kind: move
- shown to readers: Experts audited a full 16,384-feature layer using agreement among independent LLM explanations, partly showing automated re-evaluation can audit feature libraries, with humans kept in the loop.
- raw reason: Its experts used agreement among independent LLM explanations and scores to audit a full 16,384-feature SAE layer in about two hours, which partially answers whether automated re-evaluation can audit feature libraries at scale, though the workflow keeps humans in the loop rather than running as autonomous agents.

## (c2015) In a 16,384-feature SAE on Gemma-2-9b layer 31, are interpretability failures mainly driven by the SAE decomposition or by the explanation-generating LLMs?
- kind: move
- shown to readers: Separating interpretability failures into those from the SAE and those from the explaining LLM shows how much a low score reflects the SAE, though here it studies a language-model SAE.
- raw reason: The candidate directly splits interpretability failures into SAE-driven and explainer-LLM-driven causes and finds SAE noisy activation dominant, which partially answers how much a low score reflects the SAE rather than LLM errors, even though it studies a language-model SAE rather than a vision SAE.

## (c2016) Do sparse autoencoder features learned on a medical retrieval corpus yield interpretable concepts whose descriptions predict activations on unseen medical corpora?
- kind: move
- shown to readers: Testing whether feature descriptions learned on a medical corpus predict activations on unseen corpora shows how sparse features transfer out of distribution, above chance but reduced.
- raw reason: It measures how SAE feature descriptions transfer to unseen corpora and finds above-chance but reduced performance relative to in-domain.

## (c2018) Does sparsity reduce the out-of-domain retrieval degradation caused by fine-tuning on a medical corpus, compared with dense representations?
- kind: move
- shown to readers: Comparing sparse and dense representations after medical fine-tuning shows how sparse codes hold up out of domain, depending on how far the corpus is from training.
- raw reason: It shows how sparse codes perform out of domain relative to dense ones, depending on corpus distance, a direct partial answer.

## (c2025) Can invertible linear alignment maps make a neural network pass a causal abstraction test for a feature, using only a discriminative direction and a causally unrelated steering direction?
- kind: move
- shown to readers: Passing a causal abstraction test with invertible linear maps shows manipulability tests can be satisfied by spurious explanations, bearing on whether they suffice without a unique mechanism.
- raw reason: The construction shows that interchange-intervention (manipulability) tests can be passed by spurious explanations, which partially answers whether manipulability standards suffice without a uniquely identified mechanism.

## (c2026) Does distributed alignment search with a slightly more expressive-than-rotation linear alignment map find spurious features in language models on subject-gender-to-verb-number agreement and two-digit addition carry tasks?
- kind: move
- shown to readers: Slightly more expressive alignment maps yielding spurious yet causally effective features is practical evidence that alignment-based explanations are underdetermined, bearing on identifiability.
- raw reason: Finding that slightly more expressive alignment maps produce spurious yet causally effective features is practical evidence that alignment-based explanations are underdetermined, which bears on the raised identifiability question.

## (c2030) Does training each layer's sparse features to predict the next layer's sparse features, via backward sequential training, yield stronger adjacent-layer feature correspondence than other sparse-feature methods in language models?
- kind: move
- shown to readers: Training each layer's sparse features to predict the next layer's is a learned alternative to post-hoc one-to-one matching for capturing how features correspond across layers.
- raw reason: Training each layer's sparse features to predict the next layer's features is a learned alternative to post-hoc one-to-one matching, and the paper evaluates it for cross-layer correspondence against baselines.

## (c2031) Does steering sentiment and truthfulness through sparse features trained with next-layer sparse prediction work better than other sparse-feature methods at a matched output-distribution shift?
- kind: move
- shown to readers: Sparse features trained to predict the next layer steer sentiment and truthfulness better than other methods at matched output shift, partly answering whether such latents can steer.
- raw reason: The raised question doubts that prediction-trained latents, which do not reconstruct the full residual stream, can steer; the candidate shows that sparse features trained to predict the next layer (a transcoder-like objective) beat other sparse-feature methods at steering at a matched output shift, which partially answers it, though only for sentiment and truthfulness.

## (c2033) Does ablating a sparse autoencoder feature and ablating its matched feature from an SAE trained with another seed change a vision encoder's output similarly, compared with control pairs?
- kind: move
- shown to readers: Matching ablation effects on a vision encoder's output across seeds treats functional equivalence as a broader notion than permutation and scaling, measured against control pairs.
- raw reason: It operationalizes functional equivalence as matched ablation effects on model output and measures how often matched features meet it against controls.

## (c2038) Is the dictionary-size effect on unlearning selectivity associated with reduced overlap between sparse autoencoder features active on forget and retain examples?
- kind: move
- shown to readers: Larger dictionaries separate forget and retain features in GPT-2 Medium and Large but not Small, so the best size for unlearning depends on the model, though the evidence is correlational.
- raw reason: Larger dictionaries separate forget and retain features in GPT-2 Medium and Large but not in GPT-2 Small. That partially answers which dictionary size suits unlearning, and shows the answer depends on the model, though the evidence is correlational.

## (c2039) Can a jointly trained sparse bridge between patch-level and image-level sparse autoencoder features recover known part–whole structure in a vision transformer better than post-hoc statistics?
- kind: move
- shown to readers: Recovering part–whole hierarchies with a jointly trained sparse bridge shows what hierarchical structure activations reveal, under paired patch- and image-level features.
- raw reason: Recovering part–whole hierarchies from vision-transformer activations with a jointly trained sparse bridge partly answers which hierarchical objects can be recovered from activations, and under what conditions (paired patch and image features).

## (c2055) Does a spatially coupled block-sparse dictionary with residual refinement improve activation reconstruction fidelity over sparse autoencoders and block-sparse baselines on driving world model activations?
- kind: move
- shown to readers: A spatially coupled block-sparse dictionary builds spatial bias into the dictionary and reconstructs driving world model activations better than standard sparse autoencoders.
- raw reason: A spatially coupled block-sparse dictionary is a sparse dictionary architecture with a spatial inductive bias, and it beat standard sparse autoencoders on reconstruction of visual (driving world model) activations, which partially answers the raised question even though it did not lead on spatial or temporal fidelity.

## (c2063) In a toy model of superposition, is a weight penalty that shrinks weights as much as adversarial training equally robust to one-step attacks?
- kind: move
- shown to readers: Matching a weight penalty's shrinkage to adversarial training gave at least as much robustness, suggesting weight scale rather than less feature interference can explain robustness gains.
- raw reason: A weight penalty matched in shrinkage was at least as robust as adversarial training on the normalized score, which suggests robustness gains can come from weight scale rather than reduced interference and so partly answers whether vulnerability rests on feature interference.

## (c2068) Does sparse causal importance in stochastic parameter decomposition methods imply that the learned subcomponents are sparse (non-distributed) across input features, in toy models with known ground truth?
- kind: move
- shown to readers: Showing that sparse causal importance can coexist with distributed subcomponents in toy models rules out one route to a better definition of causal importance.
- raw reason: The candidate tests a concrete alternative definition of causal importance and shows it yields one-hot importance while subcomponents stay distributed, which rules out one route to improving the definition and so partially answers the raised question, though only in toy models.

## (c2070) Does increasing subcomponent rank let a parameter decomposition capture a multi-dimensional feature, such as a simplex's volume, in a single subcomponent in a toy model where rank one is insufficient?
- kind: move
- shown to readers: In a toy model, raising subcomponent rank did not gather a multi-dimensional feature into one subcomponent but entangled computations, a negative result for multidimensional features.
- raw reason: The finding gives a direct, negative partial answer to whether parameter decomposition can capture multidimensional features: in a toy model, raising subcomponent rank did not consolidate a multi-dimensional feature into one subcomponent and instead entangled computations.

## (c2075) Does using taxonomic labels as weak supervision during sparse autoencoder training increase the number of taxon-associated latents and taxa covered on iNaturalist 2021 animal images, especially long-tail taxa?
- kind: move
- shown to readers: Taxonomic labels as weak supervision roughly doubled taxon latents and widened long-tail coverage, a working hybrid of unsupervised concept discovery and user-specified concepts.
- raw reason: Injecting user-supplied taxonomic labels as weak supervision into SAE training is a working hybrid of unsupervised concept discovery and user-specified concepts, and its measured gains (about 2x taxon latents, wider long-tail coverage) partly answer whether such a hybrid is feasible and useful, even though it targets concept coverage rather than steering.

## (c2082) Does lower error in the MLP output vector imply lower error in the downstream logit-margin readout for surrogate predictors of a patch effect?
- kind: move
- shown to readers: Testing a skip transcoder shows lower error on the MLP output vector came with higher downstream readout error, bearing on whether lower reconstruction error gives better circuit fidelity.
- raw reason: The candidate tests an affine-skip transcoder directly and finds that its lower output-vector error came with higher downstream readout error, which partly answers whether skip transcoders' lower reconstruction error yields better circuit-level fidelity.

## (c2084) Do co-active SAE atoms within a dictionary subtree jointly carry class evidence more than individual atoms or random atom groups, in a vision SAE trained on ViT features?
- kind: move
- shown to readers: Co-active feature subtrees carry class evidence jointly, but coarse ones beat random groups only at 16–64 features, which speaks to what grouping scale is meaningful.
- raw reason: Co-active subtrees carry class evidence jointly, but coarse subtrees beat random groups only at 16–64 features, so the answer bears directly on which grouping scale is meaningful.

## (c2085) Does training with the Haar loss add semantic alignment of atom neighbourhoods beyond post-hoc reordering of a flat SAE into correlation clusters?
- kind: move
- shown to readers: It compares a tree-structured sparse autoencoder against a clustered flat one on semantic alignment of neighbourhoods, with mixed results on whether structure beats flat dictionaries.
- raw reason: It directly compares a tree-structured SAE with a clustered flat SAE on semantic alignment of neighbourhoods and gives mixed results, which is a genuine partial answer on whether structure beats flat dictionaries.

## (o446) How can the causal influence of individual SAE latents on a model's output be scored cheaply, without running a separate intervention for every latent?
- kind: group
- shown to readers: Gradient, logit, attribution-patching, graph, closed-form and influence-based scoring routes sit together so they can be compared and their gaps in generality seen.
- raw reason: Groups the proposed scoring routes (gradient, logit-based, attribution-patching, graph, closed-form and influence-based) so they can be compared and their gaps in generality seen.

## (o447) How can ablation be used to validate that latents identified as causally influential actually change a model's outputs or task performance?
- kind: group
- shown to readers: Ablation tests of causally selected latents are gathered to show which tasks, layers and baselines have been used to check that the selection really changes outputs.
- raw reason: Gathers the ablation tests, showing which tasks, layers and baselines have been used to check causal selection.

## (o448) How can steering be used to validate that causally selected latents give more effective control of model behaviour than latents selected by activation?
- kind: group
- shown to readers: Steering evaluations across text, reasoning, image and recurrent models sit together so one can judge whether causally selected latents consistently steer better than activation-selected ones.
- raw reason: Brings together the steering evaluations across text, reasoning, image and recurrent models so that consistency of the selection advantage can be judged.

## (o449) Why does selecting SAE latents by their activation on the input fail to find the latents that causally drive a model's output?
- kind: group
- shown to readers: Evidence on input-versus-output misalignment, active latents not being necessary, and timing sits together, along with the open question of what sets ablation effect size.
- raw reason: Groups evidence on input-versus-output misalignment, non-necessity of active latents and timing, and the open question of what sets ablation effect size.

## (o450) What limits the reliability of attribution-based scores as measures of a latent's causal effect on model output?
- kind: group
- shown to readers: Agreement among attribution methods, decoder versus encoder contributions, and local versus global scoring remain weakly tested against causal effects, limiting trust in attribution scores.
- raw reason: Exposes that agreement among attribution methods, decoder-versus-encoder contributions and local-versus-global scoring remain weakly tested against causal effects.

## (o451) How selectively does intervening on a single latent or steering direction change its target concept, without shifting other concepts or behaviors?
- kind: group
- shown to readers: Selectivity checks for single-latent or steering interventions are shown across language models, safety steering vectors, behavioral dictionaries and vision-language features.
- raw reason: Grouping these shows how selectivity is checked in several settings: language models, safety steering vectors, behavioral dictionaries and vision-language features.

## (o452) What training or regularization approaches make dictionary latents more independent, so that one concept can be changed or removed while others are retained?
- kind: group
- shown to readers: Orthogonality, concept separation, paired differences and content/style banks are different ways to make latents independent, each judged by whether other concepts are preserved.
- raw reason: Shows the different ways independence is enforced (orthogonality, concept separation, paired differences, content/style banks) and that each is judged by whether other concepts are preserved.

## (o453) How do the effects of intervening on several concepts or features at once combine, and how close do they stay to additive?
- kind: group
- shown to readers: Studies of joint and non-additive effects of intervening on several features are collected across language and vision-language models, showing where their results differ.
- raw reason: Shows how joint-effect and non-additivity studies cover language and vision-language models, and where their results differ.

## (o454) How can the validity of existing sparse dictionary evaluation metrics be established, using null models, random baselines and ground-truth checks to show they track what they are meant to measure?
- kind: group
- shown to readers: Many sparse dictionary metrics have only been checked against sanity baselines such as null models and synthetic ground truth, while positive validation on real models remains open.
- raw reason: Grouping these shows that many metrics are checked only against sanity baselines, while positive validation on real models remains open.

## (o456) How can the monosemanticity or interpretability of individual latents be scored directly, without relying on written explanations, and how well do such scores agree with human judgment?
- kind: group
- shown to readers: Many competing direct scores of latent monosemanticity are set side by side, raising the open question of how comparable they are and whether they are biased.
- raw reason: Grouping these shows the many competing direct scores and the open question of their comparability and bias.

## (o457) How can synthetic testbeds with known features or known circuits be built to test whether dictionary learning recovers true features, without arbitrary assumptions?
- kind: group
- shown to readers: Synthetic testbeds with known features or circuits show how far ground-truth benchmarks capture correlation, hierarchy and surface-form confounds when testing feature recovery.
- raw reason: Grouping these exposes how far ground-truth benchmarks capture correlation, hierarchy and surface-form confounds.

## (o460) How do standardized evaluation suites behave across dictionary size, sparsity, architecture, layer and model, and how scale-dependent are their rankings?
- kind: group
- shown to readers: Evaluation suites are compared across dictionary width, sparsity, architecture, layer and model, showing how the same metrics shift with these choices and how scale-dependent the rankings are.
- raw reason: Grouping these shows how the same metrics shift with width, sparsity and architecture.

## (o461) Do interpretability scores of latents predict their usefulness for downstream uses such as steering, concept deletion and probing, and which metrics best track that utility?
- kind: group
- shown to readers: Putting these side by side shows whether a latent's interpretability score tracks its usefulness for steering, concept deletion and probing, or whether the two come apart.
- raw reason: Grouping these exposes the link, or lack of one, between interpretability scores and practical utility.

## (o463) How well does steering with sparse dictionary latents control model outputs compared with prompting, finetuning and other representation-based steering baselines?
- kind: group
- shown to readers: Steering studies run against baselines like prompting and finetuning are kept apart from demonstrations without baselines, which shows where latents trail simpler methods.
- raw reason: Grouping the baseline-controlled steering studies separates them from the many steering demonstrations that have no baseline and shows where latents trail simpler methods.

## (o464) How well do sparse dictionary latents detect concepts and support probing compared with supervised linear probes and other non-decomposition baselines?
- kind: group
- shown to readers: Detection and probing studies that compare latents with supervised probes sit together, showing how much their baselines and pooling choices differ from one study to the next.
- raw reason: Grouping the probe-controlled detection studies exposes how inconsistent the baselines and pooling choices are, which the long list hid.

## (o465) How robust are sparse dictionary latents for detection and prediction under distribution shift, across languages and domains, and for out-of-distribution generalization?
- kind: group
- shown to readers: Work on distribution shift, cross-language and cross-domain transfer is collected to show that out-of-distribution behavior is studied in only a few scattered settings, with gaps remaining.
- raw reason: Grouping shift-related work shows that out-of-distribution behavior is studied in only a few scattered settings and still has open gaps.

## (o466) How do dictionary design choices such as architecture, training objective, dictionary size and ensembling affect how useful latents are for downstream tasks?
- kind: group
- shown to readers: Studies of architecture, training objective, dictionary size and ensembling use different benchmarks, so side by side they yield no common design recommendation.
- raw reason: Grouping design-choice studies shows they are evaluated on different benchmarks, so no common design recommendation emerges.

## (o467) How well do sparse dictionary latents support concept erasure, unlearning and spurious-correlation removal compared with neuron-level and other non-decomposition methods?
- kind: group
- shown to readers: Erasure, unlearning and debiasing studies sit together to show which compare against neuron-level or non-SAE baselines and which are only demonstrations.
- raw reason: Grouping erasure and debiasing studies exposes which of them compare against neuron or non-SAE baselines and which are only demonstrations.

## (o468) How well can latents from vision-language and vision models detect model errors and recover from them, compared with other failure-prediction baselines?
- kind: group
- shown to readers: Failure-prediction work on vision and vision-language models is gathered to show how thin the evidence is that intervening on latents actually recovers from errors.
- raw reason: Grouping the failure-prediction work shows how thin the evidence for recovery by intervention is.

## (o469) How well do latents shared across vision and language detect and reduce hallucination in multimodal models compared with other mitigation and labeling methods?
- kind: group
- shown to readers: Hallucination studies built on latents shared across vision and language are gathered to show how few of them compare against the standard mitigation baselines.
- raw reason: Grouping hallucination work shows how few of these studies compare against the standard mitigation baselines.

## (o470) How well do sparse dictionary latents predict clinical outcomes and measurements compared with dense representations?
- kind: group
- shown to readers: Clinical prediction studies sit together to show that latents reach parity with dense representations only for some types of outcome.
- raw reason: Grouping the clinical studies shows that latents reach parity with dense representations only for some outcome types.

## (o473) How do sparse dictionary methods carry over to dense text retrieval and sentence embeddings, preserving retrieval quality while giving interpretable, controllable latents?
- kind: group
- shown to readers: Dense retrieval and sentence-embedding studies share a need for retrieval-aware training objectives, and together they reveal an open gap on pooling.
- raw reason: Reveals a shared need for retrieval-aware training objectives and an open gap on pooling.

## (o474) How do sparse dictionary methods carry over to recommender-system embeddings, giving latents aligned with interpretable item and user concepts?
- kind: group
- shown to readers: Recommender-embedding studies are grouped because they share two open gaps: how to explain recommendations from latents, and whether other dictionary variants work better.
- raw reason: Groups the recommender studies with their two open gaps on explanation and dictionary variants.

## (o483) How do sparse dictionary methods carry over to time-series forecasting and clinical time-series models, giving faithful, readable latents?
- kind: group
- shown to readers: Forecasting and clinical time-series studies are grouped because both rely on structured temporal modifications, which shows how often these recur and where their limits lie.
- raw reason: Shows that structured temporal modifications recur across forecasting and clinical models, along with their limits.

## (o485) What empirical evidence shows that real networks store features as sparse, nearly orthogonal directions in superposition, rather than the pattern being an artifact of the analysis method?
- kind: group
- shown to readers: These are the direct tests of whether superposition really exists in real models, and they reveal untested areas such as non-language domains and testbeds with a known basis.
- raw reason: Collects the direct tests of whether superposition exists in real models, and exposes where it has not been tested (non-language domains, known-basis testbeds).

## (o486) How many near-orthogonal directions can real language models' representation spaces support, and what determines how much deviation from orthogonality they tolerate?
- kind: group
- shown to readers: Packing bounds for near-orthogonal directions sit with open gaps on whether the tolerance carries beyond embeddings and what drives it.
- raw reason: Groups the packing bounds with the open gaps on whether tolerance carries beyond embeddings and what drives it.

## (o489) Do trained toy models genuinely compute in superposition, and what mechanisms do they use instead?
- kind: group
- shown to readers: Audits and mechanism analyses of compressed-computation toy models are grouped because they dispute whether these models truly compute in superposition.
- raw reason: Groups the audits and mechanism analyses of compressed-computation toy models, which dispute whether they really compute in superposition.

## (o492) How do correlated, hierarchical or nested features lead sparsity-based decompositions to split, absorb or hedge features, and how does this change with dictionary width and sparsity level?
- kind: group
- shown to readers: Real and synthetic diagnoses of feature splitting, absorption and hedging sit together, leaving open whether more sparsity truly splits features or only concentrates activation.
- raw reason: Gathers the empirical failure diagnoses from real and synthetic settings, and exposes the open question of whether more sparsity truly splits features or only concentrates activation.

## (o493) What theoretical analysis can show when a reconstruction-plus-regularizer objective recovers true features and when it favors splitting, absorption or collapse?
- kind: group
- shown to readers: Theoretical analyses of when a reconstruction-plus-regularizer objective recovers true features or favors splitting, absorption or collapse sit side by side, showing which objectives have theoretical grounding.
- raw reason: Puts the toy-model, optimal-transport and recovery theories side by side, showing which objectives have any theoretical grounding.

## (o494) How does the loss landscape of a feature-decomposition objective, including its local minima, determine which features training actually finds?
- kind: group
- shown to readers: Local-minimum analyses are grouped, exposing the open question of why the merging predicted for global minimizers is not seen in trained sparse autoencoders.
- raw reason: Groups the local-minimum analyses and exposes the open question of why theoretical merging by global minimizers is not seen in trained models.

## (o495) How can the temporal and contextual structure of activations be used as a constraint or inductive bias for decomposing them into interpretable latents?
- kind: group
- shown to readers: Evidence that activations are non-stationary sits beside objectives that exploit this, and together they raise open questions about layer depth and hybrid sparsity.
- raw reason: Brings together the evidence that activations are non-stationary with the objectives that exploit this, and exposes open questions on layer depth and hybrid sparsity.

## (o496) How can a shared, interpretable concept space be learned jointly across several models or modalities, and how well does it reconstruct each model, scale to more models, and extend to new ones?
- kind: group
- shown to readers: Joint shared-dictionary designs across models are set side by side so their reconstruction, alignment, extension to new models, and open asymmetry and scaling gaps can be compared.
- raw reason: Groups the joint-dictionary designs, so their shared reconstruction, alignment and extension-to-new-model questions and the gaps on asymmetry and scaling can be compared.

## (o497) How universal are learned concepts across models of different scale, family, modality and layer type, and how should universality be decided?
- kind: group
- shown to readers: Measurements of how universal concepts are across scales, families and modalities appear next to the open problem of how to set a valid universality criterion.
- raw reason: Puts the universality measurements side by side with the open problem of calibrating a valid universality criterion.

## (o498) How can concepts that exist in only one model be found and characterized, whether the difference comes from architecture, training, fine-tuning or adaptation?
- kind: group
- shown to readers: Methods for detecting and characterizing concepts found in only one model are collected, which makes the open problem of adapting them to structurally different models easy to see.
- raw reason: Collects the detection and characterization methods for model-specific concepts, so the open question of adapting them to structurally different models stands out.

## (o499) How can we verify that concepts flagged as model-specific are truly specific, rather than artifacts of the dictionary method, training choices or shifted activations of existing concepts?
- kind: group
- shown to readers: These studies check whether model-specific concepts are real or artifacts, showing which controls already exist and which causes of false specificity remain unresolved.
- raw reason: Groups the checks against false model-specificity, showing which controls exist and which causes of artifacts remain open.

## (o500) How do the internal concepts of a model differ from those of its base or fine-tuned counterpart, and what behavioral changes do these differences explain?
- kind: group
- shown to readers: Studies that diff a model against its base or fine-tuned version sit together, showing which behavior changes they explain and leaving hybrid, attention and parameter-level diffing open.
- raw reason: Brings the diffing studies together with their open gaps on hybrid, attention and parameter-level diffing.

## (o501) How do a model's concepts change under adaptation, post-training or compression, and which are preserved, newly added or suppressed?
- kind: group
- shown to readers: Different adaptation, post-training and compression procedures are compared on which concepts they preserve, add or suppress, which also exposes the missing case of full fine-tuning.
- raw reason: Compares the effect of different adaptation procedures on concept preservation and exposes the gap on full fine-tuning.

## (o502) Which similarity measures between dictionaries, features or concept structures reliably quantify how much two models share, and how sensitive are conclusions to the measure?
- kind: group
- shown to readers: Studies using different similarity measures to quantify what two models share are placed together so the choice of measure and the robustness of conclusions to it can be judged.
- raw reason: Makes the choice and robustness of the similarity measure explicit across studies.

## (o505) Does comparing networks through sparse dictionary latents rather than raw neurons give a more reliable measure of shared representation, and why?
- kind: group
- shown to readers: Empirical and theoretical evidence on superposition sits with open questions about why comparing networks through sparse dictionary latents rather than neurons improves alignment.
- raw reason: Joins the empirical and theoretical evidence on superposition and the open questions on why alignment improves.

## (o506) How can sparse dictionary learning decompose representations that are distributed across attention heads into interpretable units and rules that describe how attention computes?
- kind: group
- shown to readers: Different ways of breaking attention-head computation into interpretable units and rules are placed together, alongside the untested cross-layer and query-key gaps.
- raw reason: Groups replacement-style sparse heads, rule-based descriptions of head-output features, key/value dictionaries, parameter-space subcomponents and per-head transcoders, and places the untested cross-layer and query-key gaps beside them.

## (o507) How can sparse dictionary learning capture representations that unfold across denoising timesteps and network blocks in diffusion models?
- kind: group
- shown to readers: Work on how diffusion-model dictionaries handle denoising timesteps and network blocks is gathered, along with the open need to scale up and the text-image stream gap.
- raw reason: Brings together the work on timestep and block structure in diffusion dictionaries, from two papers, with the open scaling goal and the text-image stream gap.

## (o508) How can sparse dictionary learning handle representations spread across the experts of mixture-of-experts models?
- kind: group
- shown to readers: Expert-aware decomposition of mixture-of-experts models is gathered with open questions on where the expert-addressed advantage comes from and on router choice and duplicated features.
- raw reason: Gathers three papers on expert-aware decomposition with the open questions about what the expert-addressed advantage comes from and about router choice and feature duplication.

## (o509) Why, and over how many layers, do features persist or remain linearly trackable across depth in a transformer?
- kind: group
- shown to readers: Measurements of how feature similarity, linear predictability and persistence change with layer distance in transformers are put together to show why and how far features carry across layers.
- raw reason: Pulls together measurements from several papers of how similarity, linear predictability and feature persistence vary with layer distance and depth.

## (o510) How can causal dependencies between features at successive layers be identified and tested, rather than inferred from weights alone?
- kind: group
- shown to readers: Weight-based linking of features across layers is set against causal tests of feature transitions, showing where weight similarity fails and where predicted coefficients miss real output changes.
- raw reason: Sets data-free weight-based linking against causal tests of feature transitions, which shows where weight similarity fails and where predicting coefficients fails to predict outputs.

## (o515) How can reconstruction error be lowered without the extra capacity producing latents that are less interpretable or that memorise individual datapoints?
- kind: group
- shown to readers: Placed together, these interpretability checks show which designs that lower reconstruction error still keep meaningful features rather than memorising individual datapoints.
- raw reason: Grouping these interpretability checks shows which error-reducing designs keep their features meaningful.

## (o517) How do the format and domain of training data affect the reconstruction error of sparse dictionaries?
- kind: group
- shown to readers: Putting these studies side by side shows how training-data format and domain breadth shape both reconstruction fidelity and the structure of the remaining error.
- raw reason: Grouping these shows how data construction and domain breadth shape both reconstruction fidelity and the error's structure.

## (o518) How can a network's features and mechanisms be read directly from its trained weights, without running a dataset through the model or relying on post hoc activation analysis?
- kind: group
- shown to readers: Work on reading features and mechanisms straight from trained weights, with no dataset, is brought together across network types so how far static reading scales can be judged.
- raw reason: Brings together the data-free weight-reading work across toy networks, bilinear layers, transcoders, neurons and pretrained weights, so the extent to which static reading scales can be judged in one place.

## (o519) How can we establish that the components a decomposition finds reflect real mechanisms the network learned, rather than artefacts of the method?
- kind: group
- shown to readers: Causal-intervention, ground-truth and weight-audit checks sit with open faithfulness and causal-mediation questions, showing which validation gaps remain for decompositions.
- raw reason: Groups the causal-intervention, ground-truth and weight-audit checks with the open questions about faithfulness and causal mediation, which shows which validation gaps remain.

## (o520) How do parameter-space decompositions differ from activation-side decompositions in what they capture of a network's mechanisms?
- kind: group
- shown to readers: Head-to-head comparisons with activation-based methods are collected to show where activation-side decompositions miss structure that parameter-space decompositions capture.
- raw reason: Groups the head-to-head comparisons with activation-based methods, which show where activation-side decompositions miss parameter-level structure.

## (o521) Under what conditions does training or architecture make features linearly represented in activations, and when does it not?
- kind: group
- shown to readers: Identifiability, architectural and unifying accounts of when features become linearly represented sit together, showing that discrete latents and nonlinear gating remain open.
- raw reason: Brings the identifiability, architectural and unifying accounts together and shows that extensions to discrete latents, nonlinear gating and relaxed assumptions are open.

## (o522) How much empirical evidence shows that concepts and latent factors are linearly decodable or additive in the activations of trained networks, and where does it fall short?
- kind: group
- shown to readers: Tests of linear decoding, additivity and composition across vision, language and medical models are separated out to show which evidence for linear representation is only partial or disputed.
- raw reason: Separates decoding, additivity and composition tests across vision, language and medical models, and shows which are only partial or disputed.

## (o523) Which concepts are represented nonlinearly, for example as circles, curves or multi-dimensional manifolds, and how can they be discovered?
- kind: group
- shown to readers: Work on finding concepts stored as circles, curves or multi-dimensional shapes is gathered here, showing which concept types and toy models have not yet been tested.
- raw reason: Collects the discovery work on cyclic, manifold and multi-dimensional features and shows which kinds of concepts and toy models remain untested.

## (o524) How can causal interventions and steering make use of nonlinear manifolds and subspaces, and how well do they work?
- kind: group
- shown to readers: Studies testing whether models actually use curved or circular concept shapes, and steer along them, sit together, revealing open questions on steering, curvature and drift.
- raw reason: Groups the causal evidence for manifold use and exposes untested steering, curvature and drift questions.

## (o525) How can dictionary learning use subspace or block units instead of single directions for multi-dimensional features?
- kind: group
- shown to readers: Group and block dictionary methods for multi-dimensional features show guarantees and partial successes, yet still fail with mixed dimensions and noisy superposed routing.
- raw reason: Shows that group and block approaches have guarantees and partial successes but still fail on mixed dimensions and noisy superposed routing.

## (o526) How can failures of sparse dictionary learning caused by nonlinear representation be detected and measured?
- kind: group
- shown to readers: Synthetic tests, scaling and capacity analyses, and the lack of nonlinear benchmarks all bear on detecting and measuring how nonlinear representation breaks sparse dictionary learning.
- raw reason: Brings the synthetic tests, scaling and capacity analyses and the missing nonlinear benchmarks into one evaluation strand.

## (o527) To what extent do linear directions and sparse dictionaries transfer across modalities?
- kind: group
- shown to readers: Failed transfer of text directions, image-specific directions and theory on modality splitting are shown together to ask how far linear directions and dictionaries carry across modalities.
- raw reason: Contrasts the failed transfer of text directions with image-specific directions and with the theory about modality splitting.

## (o528) How much do the latents learned by sparse dictionary learning differ across random initializations, and under what conditions do independently trained runs converge on the same latents?
- kind: group
- shown to readers: Direct seed-to-seed comparisons across language, vision, clinical and synthetic settings are collected so evidence on when random initialization changes the learned latents can be compared.
- raw reason: Gathers the direct seed-to-seed measurements across language, vision, clinical and synthetic settings, so evidence on when instability can be avoided can be compared in one place.

## (o529) How do dictionary size and capacity determine whether sparse dictionary learning yields a consistent, canonical set of latents?
- kind: group
- shown to readers: Work on dictionary size and capacity is grouped to show whether leftover instability in learned latents comes from optimization or from too little capacity.
- raw reason: Groups the size-scaling and capacity work, and exposes the open question of whether residual instability comes from optimization or from capacity.

## (o530) How do the choice, amount and ordering of training data affect the stability of the latents that sparse dictionary learning recovers?
- kind: group
- shown to readers: Questions on training data source, amount and order are placed together; they show that stability when data order differs between runs has not yet been tested.
- raw reason: Brings together the data-source, data-budget and data-order questions, and shows that stability under differing data order is still untested.

## (o531) How can the similarity of latents from different training runs be measured validly, so that reported stability reflects real agreement?
- kind: group
- shown to readers: Matching methods, proxy validity, uncentered cosine and statistical inference are grouped because reported stability of latents depends heavily on which similarity metric is used.
- raw reason: Puts the matching, proxy-validity, uncentered-cosine and inference concerns together, exposing how much reported stability depends on the metric.

## (o532) Under what theoretical conditions can sparse dictionary learning identify a unique, stable set of latents?
- kind: group
- shown to readers: Identifiability results for sparse dictionary learning are collected, making visible the gaps between the theory and realistic data, including settings with weak supervision.
- raw reason: Collects the identifiability results and exposes the gaps between them and realistic data, including weak supervision.

## (o533) Which architectural and training changes make learned dictionaries more stable across runs without sacrificing reconstruction?
- kind: group
- shown to readers: Proposed stabilizing changes to architecture and training are lined up so their gains can be compared and confounds such as shared initialization can be spotted.
- raw reason: Lines up the proposed stabilizing methods so that their gains and confounds, such as shared initialization, can be compared.

## (o534) Why does a stabilizing change reduce seed dependence, and what mechanisms produce instability in the first place?
- kind: group
- shown to readers: Ablation-style tests are grouped because they separate the real reason a stabilizing change reduces seed dependence from confounding factors, and probe what causes instability.
- raw reason: Groups the ablation-style tests that separate a stabilizer's real cause from confounding factors.

## (o535) At what level, such as individual latents, subspaces or clusters, are latents reproducible across runs, and how should equivalence be defined?
- kind: group
- shown to readers: These questions ask whether latents are reproducible as individual units, subspaces or clusters, which a latent-by-latent comparison hides, and how equivalence should be defined at each level.
- raw reason: Exposes the open questions about subspace-level and cluster-level equivalence that a latent-by-latent list hides.

## (o536) How reproducible are the causal and functional effects of latents across training runs?
- kind: group
- shown to readers: Studies showing that latents' weight similarity and causal similarity can disagree are grouped, to ask how reproducible their causal and functional effects are across runs.
- raw reason: Groups the work showing that weight similarity and causal similarity can disagree.

## (o537) How can numerical, platform and data-level determinism be controlled so that training pipelines reproduce the same latents?
- kind: group
- shown to readers: Questions on tiny numerical, platform or cache perturbations are grouped to show how much they change recovered latents and how to calibrate that against reseeding.
- raw reason: Shows how much variation tiny numerical or cache perturbations produce, and how to calibrate it against reseeding.

## (o538) How can the local neighbourhood geometry between features, such as relational structure and relatedness between nearby features, be recovered from a decomposition?
- kind: group
- shown to readers: Work that reads local relationships between features from their vectors and co-occurrence is gathered, apart from global shape and hierarchy building.
- raw reason: Gathers the work that reads local relational structure from feature vectors and co-occurrence, separate from global shape and hierarchy construction.

## (o542) How can the geometric relations between features and concepts be visualised so that density, angular and magnitude structure, and local and global topology are all visible?
- kind: group
- shown to readers: Visualisation approaches are grouped since they differ in how they handle distortion, locality and magnitude when showing the geometry of features and concepts.
- raw reason: Groups the visualisation approaches, which differ in how they treat distortion, locality and magnitude.

## (o543) How can the relations between features in different modalities be characterised geometrically, and what do they say about shared versus modality-specific content?
- kind: group
- shown to readers: Empirical and theoretical studies of cross-modal geometry are grouped to show what feature relations reveal about content shared between modalities versus content specific to one.
- raw reason: Groups the studies that analyse cross-modal geometry, both empirical and theoretical.

## (o549) How can activation functions that enforce sparsity in hidden units be used during training to make individual units interpretable while keeping model performance?
- kind: group
- shown to readers: Methods that enforce sparsity through the activation function, in language, vision and multimodal models, are placed together so different sparsifiers can be compared side by side.
- raw reason: Gathers the work that enforces sparsity through the activation function in language, vision and multimodal models, so the different sparsifiers can be compared side by side.

## (o550) How do capacity hyperparameters such as layer width, sparsity level and latent dimension determine the interpretability and performance of activation-constrained models?
- kind: group
- shown to readers: Capacity settings such as width, sparsity and latent size are studied across several constraint approaches but rarely tied to one shared trade-off, which grouping them makes visible.
- raw reason: Exposes that capacity settings are studied across several constraint families but are rarely tied to a common trade-off.

## (o551) How do features built into a model through a sparse bottleneck compare with features recovered by post-hoc sparse autoencoders in interpretability, causal control and steering?
- kind: group
- shown to readers: Side-by-side comparisons of built-in sparse bottleneck features with post-hoc SAE features show how the evidence differs across metrics and modalities.
- raw reason: Places the head-to-head comparisons with post-hoc SAEs under one aim, exposing how the evidence varies across metrics and modalities.

## (o552) How can regularization terms added to the training loss reduce superposition and improve neuron monosemanticity without lowering task accuracy?
- kind: group
- shown to readers: Loss-regularizer studies sit together because their mixed results, including one null result, show where soft training constraints help and where they do not.
- raw reason: Groups the regularizer studies, whose mixed outcomes, including a null result, show where soft constraints do and do not work.

## (o553) How can built-in interpretable units be used to remove, edit or steer model knowledge and behaviour with little collateral damage?
- kind: group
- shown to readers: Unlearning, steering and editing tests on built-in interpretable units are collected to show how cleanly each unit can be separated, across text and image models.
- raw reason: Groups the intervention-based tests of unit separability, such as unlearning, steering and editing, across modalities.

## (o554) How can we verify that an activation constraint truly yields faithful, individually interpretable units rather than letting superposition persist?
- kind: group
- shown to readers: Human ratings, selectivity, ablation and nameability checks are placed together to show how checks for truly interpretable units are used, and how unevenly across constraint types.
- raw reason: Shows which verification methods, such as human ratings, selectivity, ablation and nameability, are used and how unevenly across constraint types.

## (o555) How can the compute needed to train sparse dictionaries over many layers be reduced while keeping reconstruction and downstream fidelity close to standard training?
- kind: group
- shown to readers: Layer-sharing, transfer, windowed, sparse-decoding and sharded training are compared as cost-cutting routes, showing cheaper alternatives to cross-layer transcoders are still open.
- raw reason: Putting the layer-sharing, transfer, windowed, sparse-decoding and sharded-training routes together shows which cost levers have been tried and that cheaper architectures to replace cross-layer transcoders are still open.

## (o556) How much activation data do sparse dictionaries need, and how should it be selected, to reach a given quality?
- kind: group
- shown to readers: Token-budget and unique-activation studies together show where cutting training data stops costing quality, and that how activations are selected changes which metrics hold up.
- raw reason: Grouping the token-budget and unique-activation studies shows where data cuts saturate and that selection policy changes which metrics survive.

## (o557) How can the memory and storage cost of caching or producing training activations be reduced without degrading the learned dictionaries?
- kind: group
- shown to readers: Caching, quantization, compression and on-the-fly computation of activations are compared to expose the storage-versus-compute trade-off and the quality each choice costs.
- raw reason: Comparing caching, quantization, compression and on-the-fly computation exposes the storage-versus-compute trade-off and the quality loss each choice causes.

## (o558) How can a single training run yield dictionaries across many sizes and sparsity budgets, so that covering multiple operating points does not need separate runs?
- kind: group
- shown to readers: Nested, reordered, multi-k, all-sparsity-loss and inference-time-sparsity methods are set together so their fidelity-versus-flexibility trade-offs can be compared directly.
- raw reason: Putting nested, reordered, multi-k, hierarchical-loss and inference-time-sparsity approaches together allows direct comparison of how they trade fidelity for flexibility.

## (o559) How can the training cost needed for a target reconstruction quality be predicted from dictionary size, sparsity, data and compute?
- kind: group
- shown to readers: Scaling-law fits for dictionary training sit side by side, showing which variables (compute, data, sparsity, architecture) have been modelled and where the laws may not transfer.
- raw reason: Putting the scaling-law fits side by side shows which variables (compute, data, sparsity, architecture) have been modelled and where the laws may not transfer.

## (o560) How can the training objective, optimizer or weak supervision of a sparse dictionary be changed so that rare, long-tail or low-energy concepts get dedicated latents?
- kind: group
- shown to readers: Changes to the objective, optimizer and supervision for rare-concept coverage are gathered so they can be compared, revealing combinations and mechanisms not yet tested.
- raw reason: Gathers objective, optimizer and supervision interventions for rare-concept coverage, so they can be compared and their untested combinations or mechanisms become visible.

## (o561) How does the choice of training-data distribution for a sparse dictionary determine which concepts receive latents, which spurious latents appear, and whether unseen concepts can still be represented?
- kind: group
- shown to readers: Studies of data selection, domain restriction, self-generated text and concept frequency sit together, exposing open points such as the role of the model's own training-data frequency.
- raw reason: Puts the data-selection, domain-restriction, self-generated-text and frequency-dependence studies side by side, exposing open questions such as the role of the model's own training-data frequency and interpretability of self-generated-text features.

## (o563) Under what conditions can latent concepts and the causal relations among them be identified from a network's representations, so that they count as well-defined, canonical units?
- kind: group
- shown to readers: Identifiability results for latent concepts and their causal relations sit together, showing they are mostly proven in idealised settings, with misspecified assumptions left unaddressed.
- raw reason: Grouping shows that identifiability results are mostly proven in idealised settings, and the gap on misspecified assumptions is only visible once they sit together.

## (o564) How can a theory of generalization identify which learned features or units a network relies on to perform well on and off the training distribution?
- kind: group
- shown to readers: Feature-based generalization bounds and feature-learning theory are placed together, showing that no theory yet links a task to the algorithm a network chooses.
- raw reason: Grouping puts feature-based bounds and feature-learning theory side by side and shows that no theory yet links a task to the algorithm a network chooses.

## (o565) How can alignment maps be constrained so that causal abstraction tests discriminate between candidate mediators instead of succeeding on almost any network?
- kind: group
- shown to readers: Questions on alignment-map capacity and stricter abstraction criteria sit together, showing that held-out generalization of alignment maps is observed but still unexplained.
- raw reason: Grouping shows that held-out generalization of alignment maps is observed but unexplained, and that stricter criteria are an open question.

## (o566) How can weight sparsity be induced when training networks from scratch, and what does it do to capability, circuit size and the cost of reaching a given level of performance?
- kind: group
- shown to readers: Sparse-from-scratch training questions sit together to ask whether it works across architectures and scales, and show that vision-transformer and program-distillation cases are unanswered.
- raw reason: Grouping these exposes the shared question of whether sparse-from-scratch training works across architectures and scales, and shows that the vision-transformer and program-distillation questions are still unanswered.

## (o567) How can finetuning, pruning or merging of existing pretrained models make their weights sparser or more modular, so that behaviors concentrate in compact, separable components?
- kind: group
- shown to readers: Merging, low-rank adaptation, pruning and edge pruning with an adapter are very different after-the-fact routes, compared here on the shared aim of compact, separable structure.
- raw reason: Grouping these compares very different post-hoc routes (merging, low-rank adaptation, pruning, edge pruning with an adapter) on the shared aim of compact, separable structure.

## (o568) How well do the concepts represented by sparse dictionary latents persist under natural, meaning-preserving changes to the input, such as synonym substitution, added modifiers or paraphrase?
- kind: group
- shown to readers: Synonym, adjective and paraphrase studies together set measured latent instability beside the open question of whether dropped latents correspond to lost interpretable concepts.
- raw reason: Grouping the synonym, adjective and paraphrase studies puts the measured instability of latents next to the open question of whether the dropped latents correspond to lost interpretable concepts, which the flat list hid.

## (o569) How can the units recovered by decomposition methods such as sparse autoencoders be explained and evaluated against a notion of feature, including when they split, absorb or fail to align with concepts?
- kind: group
- shown to readers: Explaining and testing recovered units relies on SAE-specific theory and experiments, and seeing them together shows no shared evaluation standard yet follows from a definition of feature.
- raw reason: Grouping these shows that explaining and testing recovered units is done with theory and experiments specific to SAEs, and that no shared evaluation standard yet follows from a definition.

## (o570) How can sparse dictionary training be adapted to the geometry of model activations, such as active subspaces, dominant directions, outliers and manifold structure, to reduce dead latents and improve feature quality?
- kind: group
- shown to readers: These five remedies from separate papers target different geometric properties of activations, and none has been compared head to head, so grouping separates fixes from diagnoses.
- raw reason: Grouping these five interventions from five papers separates remedies from diagnoses, and shows they target different geometric properties (active subspace, manifold smoothness, local intrinsic dimension, outlier offset, dominant principal component) that have not been compared head to head.

## (o571) How can nonlinear components of a network, such as activations and normalization layers, be replaced or removed so that its computation becomes tractable to analyze?
- kind: group
- shown to readers: Removing nonlinearity in multilinear image models, folding normalization in language models, and the open need for tensor-compatible activations and normalization all aim at easier analysis.
- raw reason: Grouping shows nonlinearity removal across multilinear image models, normalization folding in language models, and the open question of tensor-compatible activations and normalization.

## (o572) How much performance and efficiency is lost when architectures are restricted to analyzable forms, and how can that cost be reduced or avoided?
- kind: group
- shown to readers: Small-scale results on accuracy kept under analyzable designs sit next to the open question of whether such architectures match standard ones at scale.
- raw reason: Grouping shows that the small-scale evidence on retained accuracy sits beside the open question of whether such architectures match standard ones at scale.

## (o573) To what extent do individual neurons and channels respond to a single feature rather than a mixture, and what makes some units more entangled or polysemantic than others?
- kind: group
- shown to readers: Diagnostic studies of how entangled individual neurons are sit together, apart from replacement-unit comparisons, and leave open what circuits entangled neurons form.
- raw reason: Grouping the diagnostic studies of neuron polysemanticity separates them from the replacement-unit comparisons and exposes the open question of what circuits entangled neurons form.

## (o577) What explains why neuron-aligned structure arises in some networks, including the roles of activation-function symmetry, sparsity, non-negativity and energy constraints?
- kind: group
- shown to readers: Theoretical and constraint-based explanations for why neurons align with single features are collected here, showing where their assumptions remain untested.
- raw reason: Groups theoretical and constraint-based explanations of axis alignment and shows where their assumptions are untested.

## (o579) To what extent is computation localized to particular layers or blocks rather than spread across depth, and do layers specialize in distinct roles?
- kind: group
- shown to readers: Studies of layer specialization across image, language and other domains sit side by side so that positive and negative findings can be compared.
- raw reason: Compares positive and negative findings on layer specialization across domains.

## (o580) To what extent do individual experts in mixture-of-experts models act as coherent, interpretable units, and what do they specialize in?
- kind: group
- shown to readers: Findings on expert specialization in mixture-of-experts models are collected here because they disagree on whether experts are single-feature units or unions of features.
- raw reason: Gathers the expert-specialization findings, which disagree on whether experts are monosemantic or unions of features.

## (o581) How do parallel branches, streams and recurrent modules specialize in the functions they carry, and is that specialization consistent across layers and tasks?
- kind: group
- shown to readers: Work on parallel convolution paths, streams and recurrent modules is gathered to show how little evidence exists beyond experts and how much it varies by architecture.
- raw reason: Exposes how little evidence exists for non-expert groupings and how much it varies by architecture.

## (o582) How does the scale of a language model affect which interpretable features it represents, when they become active, and how abstract or token-bound they are?
- kind: group
- shown to readers: Scale studies look at different feature properties (when features appear, how abstract they are, single-token prevalence), and none yet finds a model size where superposition begins.
- raw reason: Grouping the scale studies, with the superposition-threshold gap, shows that scale is studied through different feature properties (onset, abstractness, single-token prevalence) and that no study yet locates a scale threshold for superposition.

## (o583) What determines when, and in what order, features form during training: data statistics, optimisation dynamics, learning rates, regularisation, or the capacity to represent features in superposition?
- kind: group
- shown to readers: Theoretical, analytic and interventional accounts of what drives feature formation sit together, showing they are rarely tested against each other and leave later transitions open.
- raw reason: Putting the theoretical, analytic and interventional accounts together shows how little they have been tested against each other and exposes open questions about later transitions and the drivers of different feature trajectories.

## (o584) How does the form of internal features change during training, for example from token-specific to abstract, from language-specific to shared, from diffuse to structured, or from unstable to settled?
- kind: group
- shown to readers: Consolidation, rotation and drift of features appear in very different systems here, inviting the question of whether one common pattern of feature maturation holds across them.
- raw reason: Collecting these studies shows that consolidation, rotation and drift are observed in very different systems, and invites asking whether one common pattern of feature maturation holds across them.

## (o585) How does the formation of internal features relate to the emergence of downstream capabilities and generalization during training?
- kind: group
- shown to readers: These studies test whether features form before capabilities appear using different causal tools (feature ablation, binding timing, head ablation); none yet covers fine-tuned reasoning.
- raw reason: Grouping these shows that form-versus-function timing is tested with different causal tools (feature ablation, binding timing, head ablation) and has not yet been tested for fine-tuned reasoning.

## (o586) How is the low-dimensional geometry of training trajectories in parameter space related to the way features and generalization emerge?
- kind: group
- shown to readers: Findings on the low-dimensional shape of training trajectories come from small modular-arithmetic transformers and have been tested little on larger models.
- raw reason: Grouping these shows that the trajectory-geometry findings come from small modular-arithmetic transformers and have been tested little on larger models.

## (o587) How can the emergence of structure and functional reorganisation during training be detected in real time, without labels or task-specific evaluation?
- kind: group
- shown to readers: Weight-based and covariance-based label-free monitors of training have been tried on different systems and never compared on the same one.
- raw reason: Grouping these shows that weight-based and covariance-based monitors have been tried on different systems and not compared on the same one.

## (o588) What mathematical principles determine what sparse autoencoders compute, whether their training converges, and which design assumptions limit what feature structure they can recover?
- kind: group
- shown to readers: Theory work on sparse autoencoders (clustering and geometry, convergence, proximal and variational derivations, landscape, identifiability) sits beside the open gap on variational priors.
- raw reason: Gathers the theory work across seven papers (clustering and geometry views, convergence, proximal and variational derivations, landscape and identifiability), so the open variational-prior gap sits beside the results it builds on.

## (o589) How well can sparse dictionary latents recover the true variables or units of computation in networks whose underlying mechanism is known?
- kind: group
- shown to readers: Tests on networks whose true mechanism is known show whether recovered latents match real computational variables, kept apart from the many questions about methods.
- raw reason: Groups the known-ground-truth tests, which show whether recovered latents match real computational variables, separately from the many methods questions.

## (o590) How can components be scored exactly and without training, at fine granularity such as heads, neurons and token positions, so that circuits are found from a single pass over the model?
- kind: group
- shown to readers: Three independent training-free scoring methods show how far exact fine-grained scoring has come; they differ mainly in the unit scored, such as heads, positions, tokens or neurons.
- raw reason: Grouping three independent training-free decompositions and attribution scores shows how far exact fine-grained scoring has been achieved. It also shows that the work so far differs mainly in which unit is scored, such as heads and positions, tokens, heads and neurons, or upstream components of FFN neurons.

## (o591) How faithful to the full model, and how compact, are the circuits returned by fast circuit-discovery methods, compared with random circuits and established baselines?
- kind: group
- shown to readers: Each study judges circuit faithfulness against different baselines and settings, so side by side they show there is no shared yardstick for fast circuit-discovery methods.
- raw reason: Grouping these shows that faithfulness is judged against different baselines and in different settings, with no shared yardstick across the three studies.

## (o592) How well do circuit-discovery methods developed for text language models carry over to other model types, such as protein, multimodal and vision models?
- kind: group
- shown to readers: Circuit-discovery studies outside text models are gathered to show which modalities (protein, multimodal, vision) have been covered by fast methods and what behaviors they target.
- raw reason: Grouping the non-text studies shows which modalities have been covered by patching-free or fast discovery and which kinds of behavior they target.

## (o593) How can groups of attention heads that work together be proposed without supervision, and how reliably do they correspond to real circuits?
- kind: group
- shown to readers: Work on recovering communities of cooperating attention heads is gathered here, exposing the missing link between those communities and circuits confirmed by other methods.
- raw reason: Grouping the studies of community recovery and the open question on nominating circuits exposes the missing link between head communities and confirmed circuits.

## (o594) How well do fast gradient-based and sampling-based estimates of component effects predict the true effects of patching or removing those components?
- kind: group
- shown to readers: Validity tests of fast effect estimates sit with the open large-scale validation question, showing that existing checks are small-scale and often negative for first-order estimates.
- raw reason: Grouping the validity tests with the open large-scale validation question shows that existing checks are small-scale and often negative for first-order estimates.

## (o595) How can methods that localize model behavior to circuits or to causal variables be compared on shared benchmarks with common tasks, models, counterfactual inputs and metrics, so their rankings are comparable?
- kind: group
- shown to readers: Benchmark design, a shared-task comparison of circuit and featurizer methods, and a domain-specific variable benchmark show localization is covered, while cross-model generality and ground truth remain open.
- raw reason: Grouping the benchmark design, a shared-task comparison of circuit and featurizer methods, and a domain-specific variable-localization benchmark shows that localization has benchmark coverage, while cross-model generality and ground truth are still unaddressed.

## (o596) How well can unsupervised decompositions of activations recover known ground-truth hidden variables or feature groups, and which kinds of variables are hardest to recover?
- kind: group
- shown to readers: Tests on simulated data side by side show that indirectly acting variables are consistently hard to recover, which motivates asking for methods that handle them.
- raw reason: Putting the simulation-based tests together shows that indirectly acting variables are consistently hard to recover, which the flat list hid and which motivates the gap question on methods for those variables.

## (o597) To what extent do components found without supervision correspond to the actual units of computation, such as circuit variables, rather than to directions of high variance?
- kind: group
- shown to readers: Circuit-matching and consistency tests of unsupervised components together raise the open question of why some recovered subspaces stay uninterpretable.
- raw reason: Gathering the circuit-matching and consistency tests exposes the open question of why some recovered subspaces remain uninterpretable.

## (o599) How can the interpretability of vision foundation models be improved, through training objectives or by understanding what makes some architectures more interpretable, without reducing downstream capability?
- kind: group
- shown to readers: Placed together, the vision-specific efforts to make foundation models more interpretable show how little evidence there is so far.
- raw reason: Four vision-specific children, two of them gaps, sit scattered in the flat list. Grouping them shows that this side has little evidence so far.

## (o600) How tight can certified bounds on the deviation between a network and its extracted or substituted surrogate be made, so that they are non-vacuous for real language models?
- kind: group
- shown to readers: Bound-sharpening efforts, with the non-vacuous compact-proof gap, are collected to show which surrogate types reach non-vacuous bounds and which stay extremely loose.
- raw reason: Putting every bound-sharpening effort in one place (and the non-vacuous compact-proof gap with them) shows which surrogate types reach non-vacuous bounds and which stay extremely loose.

## (o601) How can claims that a circuit, or an edited version of it, captures a network's behaviour be checked with explicit guarantees against the original model?
- kind: group
- shown to readers: Side by side, these checks show solver-checkable guarantees hold only on a declared finite domain or calibrated artifact, while deviation after weight updates is only measured empirically.
- raw reason: Grouping solver-based circuit checks with post-edit deviation checks shows that guarantees are solver-checkable only on a declared finite domain or a calibrated artifact, while deviation after weight updates is measured only empirically.

## (o602) How can synthesizing inputs that strongly activate a feature be extended from language models to the internal features of vision and image-generation models, so that it gives interpretable, checkable images?
- kind: group
- shown to readers: Image-model feature-visualization work from two lines of research is gathered so feasibility and added-value questions sit next to the open gaps in evaluation, control and reuse.
- raw reason: The image-model children from two papers appear together, so the evaluation, control and reuse gaps (o296, o445, o444) show up next to the feasibility and added-value questions instead of being scattered through a flat list.

## (o603) How well do decomposition latents support concept-based explanation and debugging of model predictions compared with other concept-extraction and attribution methods?
- kind: group
- shown to readers: Explanation and debugging uses of decomposition latents are compared against many different concept and attribution baselines, with no shared benchmark across them.
- raw reason: Grouping these shows that explanation uses are evaluated against varied concept and attribution baselines with no shared benchmark.

## (o604) How well do sparse dictionary latents localize known causal variables in a model's representations compared with neuron-basis and other featurizations?
- kind: group
- shown to readers: These tests ask whether sparse dictionary latents beat neuron dimensions and PCA at aligning with known causal variables, across different benchmarks.
- raw reason: Grouping these exposes whether SAE latents beat neuron dimensions and PCA on causal-variable alignment across different benchmarks.

## (o605) How can sparse dictionary latents be used in model training, data curation, evaluation and monitoring workflows, and how do they compare with simpler alternatives?
- kind: group
- shown to readers: Workflow uses of sparse dictionary latents in training, data curation, evaluation and monitoring are mostly shown without strong baselines that avoid them.
- raw reason: Grouping these shows that workflow uses are mostly shown without strong non-SDL baselines.

## (o606) To what extent do the interpretability or probing quality of dictionary latents predict how useful they are for downstream tasks such as steering and topic modelling?
- kind: group
- shown to readers: Studies relating latent interpretability or probing scores to steering success are placed together to ask whether better scores actually produce better steering.
- raw reason: Grouping these exposes the cross-paper question of whether better interpretability or probing scores actually yield better steering.

## (o607) How can benchmarks measure whether sparse dictionary latents separate, detect and steer distinct concepts, including word senses and other known concepts?
- kind: group
- shown to readers: Concept-level benchmarks for word senses, detection and steering sit together, along with the open question of whether better feature labelling would improve detection and steering.
- raw reason: Five papers build concept-level benchmarks, and the open question about better labelling for detection and steering sits naturally with them.

## (o608) How can the quality of automatically generated latent descriptions be assessed along several complementary dimensions, across modalities?
- kind: group
- shown to readers: Evaluations of automatically generated feature descriptions in text and vision are gathered to show which quality dimensions and modalities have validated automated scores.
- raw reason: Grouping the text and vision description-evaluation work shows which quality dimensions and modalities have validated automated scores.

## (o609) How can the geometry of a learned dictionary, and its alignment with the input activations, indicate the quality of its latents?
- kind: group
- shown to readers: Geometric criteria for dictionaries from two lines of work sit together to show how far they have been validated against interpretability measures.
- raw reason: Geometric criteria from two papers sit together, showing how far they are validated against interpretability measures.

## (o610) How can latents be evaluated in specialised data domains against external annotations or reference labels, with control for leakage and annotation mismatch?
- kind: group
- shown to readers: Domain-specific evaluation protocols share the aims of grounding latents in external annotations and controlling for leakage, which is clearer when they sit together.
- raw reason: Many domain-specific protocols share the aims of external grounding and leakage control, which the flat list hid.

## (o611) How faithfully do activation-based interpretations of latents reflect the causal regions and effects behind them, and how can non-local or misleading latents be identified?
- kind: group
- shown to readers: Vision and language studies of non-local latents and intervention-based readings share a need for automated, validated criteria linking activations to causal effects.
- raw reason: Vision and language work on non-locality and intervention-based interpretation shows the shared need for automated, validated criteria.

## (o612) How can the task-relevant latents of a dictionary be validated statistically and causally, rather than by correlation with the task?
- kind: group
- shown to readers: Error-controlled selection of task-relevant latents and causal falsification are two sides of one validation problem, and the scaling gap for large dictionaries belongs with them.
- raw reason: Selection with error control and causal falsification are the same validation problem, and the scaling gap belongs with them.

## (o613) How can human-defined concept references, such as annotated attributes or concept bottleneck models, be used to evaluate whether vision dictionary latents recover human concepts?
- kind: group
- shown to readers: These vision studies all rely on curated human concept references, which exposes the open need for alignment evaluation that depends less on annotation.
- raw reason: These vision studies share reliance on curated references and expose the open need for less annotation-dependent alignment.

## (o614) Why is sparsity an inadequate proxy for interpretability, and how do its failures show up in real sparse decompositions and in tests of their latents' causal effects?
- kind: group
- shown to readers: Empirical and causal diagnoses of why sparsity-trained latents fall short are collected from several papers, apart from the proposed fixes.
- raw reason: Groups empirical and causal diagnoses of sparsity-trained latents across several papers, separating diagnosis from the list of proposed fixes.

## (o615) How can nested or hierarchical training objectives be designed so that dictionaries capture features at several granularities without splitting, hedging or absorbing them?
- kind: group
- shown to readers: Nested and multi-level training objectives sit together so their trade-offs in splitting, hedging and absorption can be compared directly.
- raw reason: Brings together the nested and multi-level objectives so their trade-offs can be compared directly.

## (o616) How can supervision from concept labels, annotations or ontologies in the training objective make dictionary latents align with intended concepts and resist splitting?
- kind: group
- shown to readers: Concept-supervised training objectives across modalities are gathered to show what they share and where the evidence is thin.
- raw reason: Gathers the many concept-supervised objectives across modalities, exposing what they share and where evidence is thin.

## (o618) Which objectives that do not rely on a sparsity penalty (probabilistic, information-theoretic, binary or unmixing-based) can extract interpretable features from network activations?
- kind: group
- shown to readers: Probabilistic, information-theoretic, binary and unmixing-based objectives all try to find interpretable features without a sparsity penalty, and a gap remains on other regularizers.
- raw reason: Collects the objectives that depart furthest from sparsity and includes a gap on other regularizers.

## (o619) How do changes to the sparsity-enforcing mechanism (selection rule, penalty form or encoder score) affect interpretability, dead latents and probing performance?
- kind: group
- shown to readers: Sparsity-penalty and selection variants from different studies sit together so their gains on dead latents and interpretability can be compared with genuinely different targets.
- raw reason: Groups sparsity-penalty and selection variants from several papers, so their gains can be compared with genuinely different targets.

## (o620) How do networks compute natively on features held in superposition, and what limits the accuracy of that computation?
- kind: group
- shown to readers: These questions all ask how networks compute on superposed features, covering circuits, trained networks and width thresholds, while reliability for multilayer computation stays unresolved.
- raw reason: Groups circuit-level, trained-network and dimension-threshold work on computing over superposed codes, and shows that reliability for multilayer circuits is still unresolved.

## (o621) How many features can a network of a given width represent, and what limits feature count under sparsity and tolerated interference?
- kind: group
- shown to readers: Theoretical limits on how many features a given width can hold sit beside open questions about which regimes are learnable and how tight those bounds are.
- raw reason: Puts the theoretical capacity limits next to the open questions about which regimes are learnable and how tight the bounds are.

## (o623) How can we tell whether latents learned across several layers genuinely depend on more than one layer, and whether this matters for their interpretability?
- kind: group
- shown to readers: These studies ask whether latents learned across several layers are really active at, and dependent on, more than one layer, or stay anchored to a single layer.
- raw reason: Brings together studies that probe whether multi-layer or cross-layer latents are active at several layers or stay anchored to one.

## (o624) How can decompositions of representations distributed across components be turned into causal, testable descriptions of mechanisms, such as circuits, attribution graphs and steering?
- kind: group
- shown to readers: Circuit-building, attribution-graph and steering work is gathered as the step from decomposing representations to causal, testable descriptions of mechanisms, with faithfulness still open.
- raw reason: Separates circuit-building, attribution-graph and steering work from the decomposition methods, and exposes the open faithfulness questions.

## (o625) How can a decomposition of a network's parameters into simple, sparsely used components recover its true mechanisms, including multidimensional and redundant ones?
- kind: group
- shown to readers: Parameter decomposition is shown to work on toy and small models, and these questions sit with the open gaps: a simplicity measure, multidimensional mechanisms, clustering and redundancy.
- raw reason: Grouping these shows where parameter decomposition is shown to work on toy and small models and which open gaps remain: simplicity measure, multidimensional mechanisms, clustering and redundancy.

## (o626) How much do concepts learned by sparse dictionary methods overlap across languages within multilingual models, and does geometric overlap imply that the shared concepts are functionally interchangeable?
- kind: group
- shown to readers: Geometric similarity, functional interchangeability, variation by model and layer, and what shared features encode all bear on how much concepts are shared across languages.
- raw reason: Grouping these shows that geometric similarity, functional interchangeability, variation by model and layer, and the content of shared features all address one question about cross-language sharing, and it leaves the other cross-model comparisons in the flat list.

## (o627) How can the architecture or training objective of a sparse decomposition build in structural relations among features, such as interactions, symmetry or tree-ordered neighbourhoods, instead of treating features as independent directions?
- kind: group
- shown to readers: These designs build relations among features into the decomposition, via pairwise interactions, symmetry-invariant latents or tree-ordered atoms, showing how differently relations are imposed.
- raw reason: Groups the structure-building designs (pairwise interactions, symmetry-invariant latents, tree-ordered atoms) to show how differently relations are imposed and how few are compared against each other.

## (o628) Do latents made stable across runs keep their quality, in alignment with network units, structure and concept distinctness, and in downstream interpretability benchmark performance?
- kind: group
- shown to readers: Stability-oriented sparse autoencoder variants from three studies are tested against standard baselines on quality, showing how little is known about what stabilization costs.
- raw reason: These children from three papers all test the quality side of stability-oriented variants against standard baselines, exposing how little is known about the quality cost of stabilization.

## (o629) How can sparse dictionary decomposition be run on frontier-scale language models using only limited hardware, while still yielding interpretable latents?
- kind: group
- shown to readers: Frontier-scale decomposition on limited hardware is shown only for sampled-activation dictionaries (70B, 405B); zero-training ones reach 8B, and mixture-of-experts scaling is open.
- raw reason: Grouping these shows that frontier-scale feasibility is demonstrated only for sampled-activation dictionaries (70B and 405B, with mixed results across models). Zero-training dictionaries have been tried only up to 8B, and mixture-of-experts scaling is still an open question.

## (o630) How vulnerable are the concepts represented by sparse dictionary latents, and the behavior controlled through them, to deliberately crafted perturbations of the input or of the activations?
- kind: group
- shown to readers: Input attacks and recovery of clamped behavior both probe how easily crafted perturbations can manipulate the concepts in sparse latents and the behavior steered through them.
- raw reason: Grouping the input-attack work with the intervention-recovery work shows that adversarial vulnerability has been probed both for concept representations and for steering or clamping, while defences sit elsewhere.

## (o631) How can sparse dictionary learning give concepts a structured, spatially localized and compact form, so that each latent captures a coherent region of the input rather than scattered positions?
- kind: group
- shown to readers: Image, video and image–text methods each add spatial structure so latents capture coherent regions, and side by side they show how often localization costs reconstruction or accuracy.
- raw reason: Five papers on different image, video and image–text activations each add spatial structure to the dictionary, so grouping them shows how often localization is gained at the cost of reconstruction or accuracy.

## (o632) How can we tell whether the components produced by sparsifying or modularizing a network, such as weights, neurons, adapters and circuits, correspond to distinct, interpretable mechanisms?
- kind: group
- shown to readers: These studies test whether sparse or modular components such as weights, adapters and circuits are distinct, interpretable mechanisms, next to the open question of polysemanticity at larger width.
- raw reason: Eight children from six papers test interpretability, monosemanticity and mechanism fidelity of sparse or modular components, and grouping them exposes the open polysemanticity question (o402) next to the evidence.

## (o633) What evidence shows that sparse dictionary latents defined over coarser units (reasoning steps, chunks, turns) carry information that token-level latents miss, across prediction, persistence, explanation and steering?
- kind: group
- shown to readers: Evidence that latents over reasoning steps, chunks or turns capture more than token-level ones is spread across several test types, with no sentence-level comparison among them.
- raw reason: Grouping these eight children shows that the evidence is spread across several granularities and test types, and that no sentence-level comparison appears among them.

## (o634) How do the geometry and statistics of a model's activations, such as effective dimensionality and feature frequency, shape the outcome of dictionary training, including dead latents?
- kind: group
- shown to readers: Activation geometry and statistics, such as effective dimensionality and feature frequency, are tied to dead latents here, with the causal mechanism and frequency distribution still open.
- raw reason: Groups the empirical link between geometry and dead latents, the causal question behind it, and the open gap on feature-frequency statistics.

## (o635) How do choices about how components are ablated during circuit discovery affect whether the circuits found are faithful to the model and remain exact on inputs not used in discovery?
- kind: group
- shown to readers: Comparisons of zero, mean and adversarial ablation sit beside a test of exactness on fresh inputs, since no study checks one ablation choice for both faithfulness and generalization.
- raw reason: Putting the ablation-type comparisons next to the fresh-input exactness test shows that no study yet checks one ablation choice for both faithfulness and generalization to unseen inputs.

## (o636) To what extent can individual attention heads, and the groups of heads they form, serve as interpretable units of a transformer's computation?
- kind: group
- shown to readers: Single-head function and head-level organization sit with the open gap on using head localization to intervene, all bearing on whether attention heads are interpretable units.
- raw reason: Puts single-head function and head-level organization alongside the stated gap on using head localization to intervene, which the long flat list hid.

## (o637) Can circuits and feature analyses be carried out directly in a model's neuron basis, rather than in a learned basis, while staying sparse, faithful and interpretable?
- kind: group
- shown to readers: These studies build circuits and find features directly in neurons, across models and tasks, to see whether the neuron basis can match learned bases in sparsity, faithfulness and interpretability.
- raw reason: Groups the work that builds circuits and finds features directly in neurons across different models and tasks.

## (o638) When and how do learned non-architectural units, such as sparse features, subspaces or split neurons, improve on architectural units, and how can they be validated?
- kind: group
- shown to readers: Comparisons of learned units with neurons, splitting of entangled units and validation of subspaces sit together, showing how conclusions depend on the choice of basis.
- raw reason: Groups the comparisons of learned units with neurons, the splitting of entangled units and the validation of subspaces, showing how conclusions depend on the choice of basis.

## (o639) At what points during pretraining do a language model's internal features and components first appear, persist, or fade, and how can these timings be read from training checkpoints?
- kind: group
- shown to readers: Studies that read training checkpoints to time when features appear, persist or vanish sit together, and they raise whether each component of a model settles on its own schedule.
- raw reason: Pulls the checkpoint-timing studies from four papers into one branch and exposes the gap about whether every component settles on its own schedule, which the flat list hid.

## (o643) How does the interpretability of latents from sparse dictionaries compare with that of other decompositions and units of the network, and how can such comparisons be made fair?
- kind: group
- shown to readers: Side by side, comparisons of sparse dictionary latents with other decompositions show that results depend on scoring choices, such as one-sided tail scoring, that can favor one method.
- raw reason: Shows that comparisons with other decompositions depend on evaluation choices, such as one-sided tail scoring, that can favor one method.

## (o644) How can the collective, set-level structure of latents, including category boundaries and compositionality, be evaluated beyond individual-latent metrics?
- kind: group
- shown to readers: Questions about how latents work together as a set, such as category boundaries and compositionality, are gathered because metrics that score each latent alone cannot answer them.
- raw reason: Groups the set-level, collective and compositional questions that per-latent metrics cannot answer.

## (o645) How can the interpretability of learned latents, and failure modes such as feature splitting, absorption and hedging, be measured reliably across dictionary widths, sparsity levels, layers and architectures?
- kind: group
- shown to readers: Measurement questions on absorption, splitting, hedging and monosemanticity show where metrics exist and where they are missing, such as linking decoder similarity to harmful splitting.
- raw reason: Grouping the measurement-focused children shows where absorption, splitting, hedging and monosemanticity metrics exist and where they are still missing, for example how decoder similarity relates to harmful splitting.

## (o648) How can computation between features, including interactions across nonlinearities, be traced as sparse, tractable structure in a network's weights rather than inferred from activations alone?
- kind: group
- shown to readers: Work tracing feature interactions in weights through Jacobians, bilinear layers and subcomponent interactions shares open questions about how complete the resulting interaction descriptions are.
- raw reason: Groups the Jacobian, bilinear-weight and subcomponent-interaction work, and exposes the shared open questions on how complete such interaction descriptions are.

## (o649) Under what conditions do singular directions and other parameter-linked components align with a network's real features, including when features outnumber dimensions or interfere through superposition?
- kind: group
- shown to readers: Theory on when singular directions match real features, plus open questions on allocating features and handling superposition, together show what limits weight-based circuit understanding.
- raw reason: Groups the theoretical results with the open questions on feature allocation and superposition that limit weight-based circuit understanding.

## (o650) How do the objectives used to align concepts across models or modalities (translation, consistency, distributional, post hoc alignment) behave, and what can each recover or cost in reconstruction?
- kind: group
- shown to readers: Translation, consistency, distributional and post hoc alignment objectives are one question: when concept alignment is possible across models or modalities and what it costs in reconstruction.
- raw reason: Grouping these exposes that objective equivalence, supervision needs and modality-specific direction geometry are the same question about when alignment is possible and what it costs, which the flat list hid.

## (o651) How much of the interpretability and feature quality of standard sparse dictionaries is retained when the cost of training or storing them is reduced?
- kind: group
- shown to readers: Interpretability and feature-redundancy checks for cost-cutting designs such as layer sharing, expert routing and sparse decoders show that only a few such designs have been examined.
- raw reason: Grouping these checks shows that interpretability and feature-redundancy checks have been run for only a few cost-cutting designs (layer sharing, expert routing, sparse decoders), which the flat list hid.

## (o652) How far do current validity criteria for mechanistic explanations single out a unique explanation of a network's behaviour, rather than admitting many equally valid ones?
- kind: group
- shown to readers: Studies enumerating valid explanations, searching for more of them and asking about identifiability put the evidence on multiplicity and its limits in one place, making missing criteria visible.
- raw reason: Grouping the enumeration studies, the constructive search for additional valid explanations and the identifiability sub-goal puts the evidence on multiplicity and its limits in one place, so the missing criteria become visible.

## (o653) How well do new circuit-discovery methods recover circuits that are already known, and how closely do they agree with established circuit finders at lower cost?
- kind: group
- shown to readers: Validation studies of new circuit finders each use a different reference, such as manual circuits, a known induction circuit or ACDC and EAP outputs, and no common benchmark links them.
- raw reason: Grouping the three validation studies shows that each uses a different reference (manual circuits, a known induction circuit, ACDC/EAP outputs) and that no common benchmark ties them together.

## (o654) How much do discovered circuits vary across prompt templates, languages, related classes and repeated runs, and what must a circuit finder capture to reflect this variation?
- kind: group
- shown to readers: Circuit variation across prompt templates, languages, image classes and repeated runs is studied separately in each setting, with no shared measure of circuit similarity or stability.
- raw reason: Grouping text-prompt variation with vision-class and run-to-run variation exposes that circuit variation is studied separately in each setting, with no shared measure of circuit similarity or stability.

## (o655) At which input token positions and layers does a model carry a concept, and how can these be found automatically?
- kind: group
- shown to readers: Selector-based, probe-based and masking-based ways of locating a concept's token positions and layers are placed together to show whether they agree on which positions and layers matter.
- raw reason: Putting selector-based, probe-based and masking-based localization together shows whether they agree on which positions and layers matter.

## (o656) How can the low-dimensional subspaces that mediate a concept be identified, and do they correspond to distinct mediators?
- kind: group
- shown to readers: Subspaces found by learning, by language decomposition and from weights are each checked for distinctness and causal role in different ways, which this grouping makes comparable.
- raw reason: Grouping these exposes how differently found subspaces (learned, language-based, weight-based) are checked for distinctness and causal role.

## (o657) How can a single sparse dictionary be trained over activations from several layers so that its latents stay faithful, interpretable and useful for downstream tasks?
- kind: group
- shown to readers: Routed, all-layer, selected-layer and residual-based multi-layer dictionaries can be compared on reconstruction, interpretability and probing, and the concatenated-layer design remains untried.
- raw reason: Brings together routed, all-layer, selected-layer and residual-based multi-layer dictionaries, so they can be compared on reconstruction, interpretability and probing, and shows the untried concatenated-layer design.

## (o658) How can features learned separately at different layers be matched or linked so that their correspondence across depth is accurate and usable?
- kind: group
- shown to readers: Methods for matching features across layers and using them to skip layers sit with the open gap of telling carried-over features from linear combinations of earlier ones.
- raw reason: Groups the matching methods and their use for layer skipping with the open gap on telling carried-over features from linear combinations of earlier ones.

## (o659) How can models with constrained activations be trained to match the capability and efficiency of unconstrained models of comparable size, across different kinds of constraint and different tasks?
- kind: group
- shown to readers: Competitiveness checks against dense baselines show which constraint families have been tested at scale and which only in small or single-task settings.
- raw reason: Putting the competitiveness checks side by side shows which constraint families have been compared with dense baselines at scale and which have only been tested on small or single-task settings.

## (o660) How can independently trained models be compared directly through their weights, in a way that respects parameter symmetries, to tell whether they are functionally equivalent and where they differ?
- kind: group
- shown to readers: Data-free weight comparison can already test equivalence, detect backdoors and localize changes, while attempts to align weights directly under symmetries have so far failed.
- raw reason: Grouping these shows what data-free weight-space comparison can already do (equivalence, backdoor detection, localization) and that attempts to align weights directly under symmetries have so far failed.

## (o661) How do unsupervised linear and clustering decompositions of activations compare with sparse dictionary learning in the structure they recover, the quality of their directions and the cost of building them?
- kind: group
- shown to readers: Head-to-head comparisons of classical linear and clustering decompositions with sparse autoencoders are kept apart from questions about what the components themselves are.
- raw reason: Groups the head-to-head comparisons of classical decompositions with SAEs, separating the comparison question from the questions about what the components are.

## (c2118) Is there evidence that attention features are in superposition across attention heads within a layer and across layers in a transformer language model?
- kind: move
- shown to readers: A two-layer sparse decomposition of attention outputs roughly halved L0 at fixed error versus two single-layer ones, partial evidence that attention structure spans layers and suits a cross-layer variant.
- raw reason: A two-layer sparse decomposition of attention outputs roughly halved L0 at fixed error compared with two single-layer ones, which is direct partial evidence that a cross-layer variant captures attention structure spanning more than one layer, though it does not show the inter-token interaction mechanism itself.

## (c2128) Can cheap heuristics (weight magnitude, expected attribution, target-weighted attribution, activation frequency) separate real weights from interference weights in toy superposition models?
- kind: move
- shown to readers: Testing cheap heuristics against loss-based ground truth gives a preliminary, partial answer to correcting global weights for interference, though it leaves the inhibitory-connection part open.
- raw reason: Testing which cheap heuristics separate real from interference weights against loss-based ground truth is a preliminary partial answer to how global weights could be corrected for interference, even though it does not resolve the inhibitory-connection part.

## (c2137) What attention mechanism lets Claude 3.5 Haiku judge whether a stated answer to a simple factual or arithmetic yes/no question is correct, without first computing the answer?
- kind: move
- shown to readers: It shows, in one narrow task, how attention heads choose where to look through query-key matches between interpretable features, and steering those heads confirms they matter.
- raw reason: The later paper partly answers the raised question: in one task it attributes how attention heads decide where to attend (concordance and discordance heads) to query-key matches between interpretable features, and it shows the heads matter by steering them, even though the task studied is narrow.

## (c2147) Can a sequential removal schedule with an auxiliary loss on residual-stream standard deviation stably convert pretrained GPT-2 models into LayerNorm-free models using little fine-tuning data?
- kind: move
- shown to readers: A staged removal schedule with an extra loss is a concrete route to stable, data-light LayerNorm-free models, and its costly tuning and failed runs bear on training stability.
- raw reason: The sequential removal schedule with an auxiliary loss is a concrete technique for stably and data-efficiently obtaining interpretability-friendly LN-free models, and its report of costly tuning and failed runs partially answers how to improve optimization stability and training efficiency.

## (c2151) Do neuron groups found with a game-theoretic coalition method (hedonic game, PAC-Top-Cover) show stronger functional importance, feature alignment and predictivity than clustering baselines in LoRA-tuned LLM rerankers?
- kind: move
- shown to readers: Neuron groups defined by ablation effects beat activation-based clustering baselines, which directly addresses finding groups by causal contribution rather than activations alone.
- raw reason: Showing that ablation-defined coalitions beat activation-based clustering baselines directly answers o267's 'causal contribution rather than activations alone', fitting better than o638's architectural-versus-learned framing (the baselines are clusterings, not single neurons), and it keeps this paper's method and validation together under one goal.

## (c2152) Can groups of neurons with non-additive joint ablation effects be identified efficiently in transformer MLP layers using game-theoretic stable coalition formation with probabilistic stability guarantees?
- kind: move
- shown to readers: Coalitions built from joint ablation effects group neurons by causal effect, not activation, and add a second method and a language-model setting beside the vision-only decomposition work.
- raw reason: Coalition formation over joint ablation effects groups neurons by their causal effect on the output rather than by their activations, which is exactly o267's aim, so o267 is the better home; it also sets a second route and a transformer-LLM setting beside the vision-only contribution-decomposition children, exposing an untested comparison between methods.

## (c2153) How do neuron coalitions persist, split, merge or vanish across consecutive mid-depth MLP layers (7–14) in LoRA-tuned LLM rerankers?
- kind: move
- shown to readers: Tracking neuron coalitions that persist, split, merge or vanish is a many-to-many alternative to one-to-one matching that explicitly handles features with no match.
- raw reason: Tracking neuron coalitions as they persist, split, merge or vanish is a concrete many-to-many alternative to one-to-one matching that explicitly accounts for unmatched (vanishing) features, so its answer gives a partial answer to the raised question rather than only sharing its topic.

## (c2155) Is block sparsity the prior matched to activations modeled as a sparse sum of low-dimensional manifolds, and do block-sparse featurizers recover known manifold factors in synthetic data?
- kind: move
- shown to readers: Block-sparse featurizers learn feature subspaces from activations without hand-specifying them and recover known manifold factors in synthetic data, so geometry can be learned.
- raw reason: Block-sparse featurizers learn multi-dimensional feature subspaces from activations without hand-specifying them and recover known manifold factors in synthetic data, which partly answers whether feature geometry can be learned rather than hypothesised.

## (c2156) What is the typical intrinsic dimensionality of individual concepts (blocks) learned from DINOv3 activations, as measured by stable rank?
- kind: move
- shown to readers: Measuring how many dimensions each learned concept block spans in DINOv3 activations treats subspaces as the unit of decomposition, which fits better than a framing tied to SAE features.
- raw reason: c2156 measures the intrinsic dimensionality of concept subspaces learned by a block decomposition of DINOv3 activations, which directly characterises subspaces as units of decomposition, and so fits o545 better than o71, whose SAE-specific framing its current relation already flags as a mismatch; the move stays within max_depth and the fan-out band.

## (c2157) Do the curve-detector neurons and sparse autoencoder features in InceptionV1 early layers read from a single continuous curve-orientation manifold?
- kind: move
- shown to readers: A learned block recovers the curve-orientation manifold as one connected, low-dimensional, interpretable structure in a real vision model, showing a feature's metric space can be learned.
- raw reason: A learned block recovers the curve-orientation manifold as one connected, low-dimensional, interpretable structure in a real model, so it partly answers whether a feature's metric space can be learned from representations while staying interpretable.

## (c2160) Can moving within a learned block subspace of SDXL diffusion model activations steer image generation along interpretable concept variation?
- kind: move
- shown to readers: Moving along a fitted map of a learned block manifold gives semantically coherent image variation, qualitatively showing the learned feature space is interpretable.
- raw reason: Steering along a fitted map of a learned block manifold gives semantically coherent variation, a qualitative partial answer to the interpretability half of the raised question.

## (c2161) In a trained one-layer transformer, can interference weights be identified among virtual weights by measuring their effect on outputs (effectiveness) and on training loss (helpfulness)?
- kind: move
- shown to readers: Applying output-effect and loss-change definitions to individual weights in a trained transformer provides ground truth for checking a filtering heuristic, though only in a one-layer model.
- raw reason: The later paper applies the principled output-effect and loss-change definitions to individual weights in a trained transformer and uses them to check the effectiveness-filtering heuristic, which partly answers the raised question even though it only tests a one-layer model rather than a large one.

## (c2163) Does raw virtual weight magnitude reliably indicate which connections in a one-layer transformer are functionally important?
- kind: move
- shown to readers: Using the principled effectiveness and helpfulness definitions as ground truth, raw weight magnitude proves unreliable as a heuristic, though only in a one-layer model rather than a large one.
- raw reason: The later paper uses the principled helpfulness and effectiveness definitions as ground truth to test a heuristic (raw virtual weight magnitude) and finds it unreliable, which partially answers the raised question even though it covers only a one-layer model rather than a large one.

## (c2165) Can a trained transformer's computation be expressed exactly as virtual weights between tokens, positions, transcoder features and logits, with output effect scored for every weight?
- kind: move
- shown to readers: Expressing computation exactly as virtual weights among features, tokens and logits, each scored by output effect, ties features to weight structure, though weight edits go untested.
- raw reason: Expressing the model's computation as virtual weights between transcoder features, tokens and logits, each scored for output effect, is a partial answer to mapping features back to parameters: it shows feature-level units can be tied exactly to weight structure and ranked by effect, even though it does not test actual weight edits.

## (c2172) Can explanations of language-model neurons be tested by having a second agent write strongly activating examples and near misses from the explanation alone?
- kind: move
- shown to readers: Having a second agent write strong examples and near misses from an explanation measures activations on each side of the boundary (76% vs 11%), though it studies neurons, not SAE features.
- raw reason: The candidate measures activations on generated strong examples versus near misses (76% vs 11%, against 1% for distant concepts), which gives a partial answer to whether generated text can locate the boundary between activating and non-activating inputs, even though it studies neurons rather than SAE features.

## (c2175) In toy models with correlated input groups and a hidden neuron layer, do related inputs share representations instead of being packed independently?
- kind: move
- shown to readers: Higher input density pushes a nonlinear toy model on correlated inputs toward shared, PCA-like representations, bearing on when sharing wins, though ReLU filtering isn't tested directly.
- raw reason: The candidate names a condition, higher input density, that pushes a nonlinear toy model on correlated inputs toward shared, PCA-like representations, which partly answers when constructive sharing dominates even though it does not test ReLU filtering directly.

## (c2177) Can most routed MLP neuron activations in a mixture-of-experts LLM be ablated while preserving model behavior, with only a light fine-tune to recover reasoning performance?
- kind: move
- shown to readers: Keeping behavior after ablating about 92% of the weakest routed neurons, where random subsets fail, estimates how much behavior sparse neurons carry, in one model and with a fine-tune.
- raw reason: Keeping behavior close to the original after ablating about 92% of the weakest routed neuron activations, with random subsets failing, is a pipeline-independent partial estimate of how much behavior a sparse set of neurons can carry. It is limited to one MoE model and needs a fine-tune for reasoning.

## (c2183) How many neurons are needed to preserve a single-token prediction, and does this stay sparse across autoregressive generation, in a mixture-of-experts LLM?
- kind: move
- shown to readers: Recovering 90% of a token's logit margin with 0.2–0.8% of active routed neurons directly measures how sparse a sufficient neuron set is, independent of any community-discovery pipeline.
- raw reason: Recovering 90% of a token's logit margin with 0.2-0.8% of active routed neurons, and needing about 500 neurons per token in generation, directly measures neuron-sparse sufficiency outside any community-discovery pipeline. This partially answers how much behavior admits neuron-sparse explanations.

## (c2189) Does the drop in concept decodability from the full SAE code to the surfaced top-k latents, measured on matched pairs, reveal concepts that a surfaced reason-code fails to carry?
- kind: move
- shown to readers: It proposes a concrete metric, the drop in decodability from the full SAE code to surfaced latents, for whether features carry decision-relevant information, and reports where it fails.
- raw reason: It proposes and tests a concrete metric, the drop in decodability from the full SAE code to the surfaced latents, for whether features carry decision-relevant information, and reports where it fails, which is a genuine partial answer to how such metrics can be developed.

## (c2192) Do reconstruction metrics detect defective shipped SAE checkpoints in a public suite?
- kind: move
- shown to readers: On real-model SAE checkpoints with no ground truth, reconstruction metrics exposed miscalibrated ones, partly showing they track quality, though only for gross defects.
- raw reason: On real-LLM SAE checkpoints, where no ground truth exists, reconstruction-based metrics exposed miscalibrated checkpoints, which is a partial real-model answer to whether the metrics track quality, though only for gross defects.

## (c2195) Do sparse autoencoder features that share co-activation contexts but are negatively coupled form interpretable groups of alternative values of a common semantic type in language models?
- kind: move
- shown to readers: Across four models, mutually exclusive yet co-activating SAE features form cliques judged interpretable as values of one type, supporting feature groups as a meaningful scale of analysis.
- raw reason: Across four models, the later paper shows that groups of mutually exclusive, co-activating SAE features form cliques judged interpretable as values of one type, which partially answers the raised question by supporting group-level analysis as a meaningful scale.

## (o1039) How can evaluation metrics for sparse dictionaries be checked against null models, such as randomized networks or frozen random components, to show they separate trained dictionaries from meaningless ones?
- kind: group
- shown to readers: Several studies test different metrics and domains against random-network or frozen-random baselines, and side by side they show when metrics separate trained dictionaries from random ones.
- raw reason: Several papers apply random-model and frozen-random-component baselines to different metrics and domains, and grouping them exposes the shared open question of when metrics separate trained from random.

## (o1040) How well do reconstruction error and sparsity indicate the quality of a sparse dictionary, and what further checks are needed to capture feature recovery and downstream usefulness?
- kind: group
- shown to readers: Studies across modalities that test whether reconstruction error and sparsity track feature quality sit together because they share the open question of whether these proxies actually hold.
- raw reason: Many papers across modalities test whether reconstruction and sparsity track feature quality, and grouping them exposes the shared gap on whether the proxies hold.

## (o1041) How can the validity of automated interpretability and explanation-scoring metrics be established against causal effects, sanity checks, known concepts and aggregation artifacts?
- kind: group
- shown to readers: Validation of automated interpretability scores is kept apart from reconstruction critiques, showing which scoring designs have been stress-tested against causal effects, sanity checks and known concepts.
- raw reason: Grouping the auto-interp validation work separates it from reconstruction-based critiques and shows which scoring designs have been stress-tested.

## (o1042) How can feature-recovery and sparsity-based metrics be validated against the causal role of the features they credit?
- kind: group
- shown to readers: Side by side, these studies of causally inert and causally counted features show whether correlational recovery and sparsity metrics reflect real causal structure.
- raw reason: Grouping the causal-inertness and causal-count studies exposes whether correlational recovery and sparsity metrics reflect causal structure.

## (o1043) How can the Jacobian between input and output sparse-autoencoder latents of an MLP be made sparse, so that interactions between features are tractable and form interpretable computational units?
- kind: group
- shown to readers: Work from two papers on making Jacobians between input and output latents sparse sits with the question of how well Jacobians capture the computational structure that matters.
- raw reason: Grouping the Jacobian-sparsity work from two papers with its gap question shows how far Jacobians capture the structure that matters, which the flat list hid.

## (o1045) How can groups of related or cross-layer features be used to steer model outputs causally, and how well does this control behaviour compared with intervening on single features?
- kind: group
- shown to readers: These steering studies all test steering alone, which leaves open whether the features that steer outputs match the features found by circuit analysis.
- raw reason: Grouping the steering studies shows that they test steering alone, and the gap question exposes the untested link between steering features and circuit-analysis features.

## (o1046) How can replacement models and attribution graphs be built so they are faithful, readable causal surrogates of a model's computation, including features that are inactive but relevant?
- kind: group
- shown to readers: Work on building and simplifying replacement models and attribution graphs sits together because how much a graph loses, and what it misses, is largely unmeasured.
- raw reason: Gathering the graph-building and graph-simplification work shows that how much a graph loses, and what it misses, is largely unmeasured.

## (o1047) How faithful are circuits and explanations from replacement models when tested against interventions and compared with random or alternative baselines?
- kind: group
- shown to readers: Faithfulness checks of replacement-model circuits are collected so one can see how much the verdicts depend on the choice of baseline, method and modality.
- raw reason: Putting the faithfulness checks together shows how much the verdicts depend on the choice of baseline, method and modality.

## (o1048) How can latent evaluations in specialised domains control for label leakage, confounders and near-duplicate data, so that results reflect learned structure and not contamination?
- kind: group
- shown to readers: Each of these domain studies guards against a different source of leakage or confounding, such as covariates, label contamination, fold design and matched pairs.
- raw reason: Grouping these exposes the different leakage and confound sources (covariates, label contamination, fold design, matched pairs) that a flat list hides.

## (o1049) How can reference annotations or benchmarks be built for a specialised domain so that latents can be scored against domain-grounded ground truth?
- kind: group
- shown to readers: Code, driving, satellite and time-series domains each obtain reference labels differently; seeing them together shows what a shared recipe for building such labels would need.
- raw reason: Grouping these compares how code, driving, satellite and time-series domains obtain reference labels, which shows what a shared construction recipe would need.

## (o1050) How far does evidence for superposition extend beyond language models to other architectures and data types, such as time series models, vision networks and image generators?
- kind: group
- shown to readers: Superposition questions on time-series, convolutional and diffusion models expose gaps beyond standard feed-forward benchmarks: attention, residual streams, complex domains and generative models.
- raw reason: Grouping the time-series, convolutional and diffusion-transformer questions exposes gaps outside the feed-forward layers of standard benchmarks: attention and residual streams, complex domains, and generative models.

## (o1051) How can controlled testbeds with known feature structure be used to check that tests for superposition and polysemanticity recover the true underlying features?
- kind: group
- shown to readers: A toy-model reproduction, a compressed-MLP construction and a known-basis language model question together show that the move from toy to natural-text testbeds with a known reference is unfinished.
- raw reason: Putting the toy-model reproduction, the compressed-MLP polysemanticity construction and the known-basis language model gap together shows that the move from toy to natural-text testbeds with a known reference is still unfinished.

## (o1052) How well do natural-language descriptions of latents and neurons predict their activations, their sensitivity to context and the effects of intervening on them?
- kind: group
- shown to readers: Explanation validity is tested here on different units, features and neurons, with different checks, which shows where predictive checks of natural-language descriptions agree and where they diverge.
- raw reason: Three papers test explanation validity on different units (SAE features, neurons) and with different checks, which makes it clear where predictive checks agree and where they don't.

## (o1053) How can null and control experiments separate genuine model differences from artifacts of dictionary training, such as seed, size, sparsity or limited feature capacity, in concepts flagged as model-specific?
- kind: group
- shown to readers: Null tests, artifact questions and explanations based on density and symmetry sit together, showing that the near-equal number of exclusive features in both models still lacks a settled cause.
- raw reason: Grouping the identical-model null test, the artifact-versus-real-difference question, and the density and symmetry explanations shows that the symmetry of exclusive features still lacks a settled cause, which the flat list hid.

## (o1054) How well do decompositions of activations that use temporal structure preserve reconstruction fidelity and feature interpretability, compared with standard sparse autoencoders?
- kind: group
- shown to readers: Reconstruction and interpretability checks across papers and settings show whether the cost of a temporal objective, relative to standard sparse autoencoders, holds beyond a single setting.
- raw reason: Grouping the reconstruction and interpretability checks across papers and settings shows whether the cost of a temporal objective holds beyond one setting.

## (o1055) How well can a temporal objective recover and cleanly isolate temporal and contextual structure in latents that standard sparse autoencoders miss?
- kind: group
- shown to readers: Recovery and isolation tests placed together show how far temporal structure is gained and separated in latents, and which kinds of structure have been tested.
- raw reason: Putting the recovery and isolation tests together shows how far temporal structure is gained and separated in latents, and which kinds of structure have been tested.

## (o1056) How well does editing sparse dictionary latents remove a model's reliance on spurious or unwanted concepts, such as background or demographic cues, compared with other removal approaches?
- kind: group
- shown to readers: Different ways of choosing which concepts to remove, such as editing latents, ablating circuit concepts or searching annotations, can be compared on one question: removing spurious reliance.
- raw reason: Grouping these children lets the different ways of choosing which concepts to remove be compared on one question, which the flat list hid.

## (o1057) How well can causal links between features at successive layers be identified from model weights alone, without running data through the model?
- kind: group
- shown to readers: The original claim that decoder-weight similarity links features across layers sits with two recall tests in different models, showing whether weight-only linking holds up causally.
- raw reason: Grouping the original weight-based claim with its two recall tests in different models shows whether weight-only linking holds up causally, which the flat list hid.

## (o1058) How can functionally distinct populations of attention heads be identified, and to what extent can they be causally isolated by intervening on them without disturbing the model's other behavior?
- kind: group
- shown to readers: Studies from two papers identify populations of attention heads and then intervene on them, sharing questions about how to identify them and what side effects isolating them causes.
- raw reason: Several children across two papers identify head populations and then intervene on them, exposing shared questions about identification and side effects of isolation.

## (o1059) How can a sparse dictionary trained on one input distribution be adapted to a new domain so that it works well there, without needing full retraining or losing performance on the original domain?
- kind: group
- shown to readers: Residual-error training, dictionary extension, fine-tuning comparisons and gradient-free decoder adaptation are alternative routes to adapting a dictionary to a new domain, so they are compared together.
- raw reason: Brings together residual-error training, dictionary extension and fine-tuning comparisons, and gradient-free decoder adaptation, so they can be compared as alternative routes to the same aim.

## (o1060) What do neuron activations outside the strongest positive responses, such as weak, gate-closed or falling ones, reveal about what a neuron computes?
- kind: group
- shown to readers: Studies of weak, gate-closed and falling activations, plus the open question of what they contribute, show what regimes beyond a neuron's strongest responses add to its computation.
- raw reason: Grouping these studies and the open gap on weak and gate-closed activations exposes what those regimes contribute to computation, which the flat list hid.

## (c2232) Can a strongly solved game serve as exact ground truth for grading concept claims about a trained network and the tests that validate them?
- kind: move
- shown to readers: Exact ground truth from a solved game lets concept claims be graded and false passes on random directions counted, bearing on metrics that separate real features from random ones.
- raw reason: Grading concept claims against exact ground truth and measuring false-pass rates on random directions directly addresses the raised paper's concern that metrics cannot tell real features from random ones, so it partly answers how significance metrics can be built and calibrated, albeit within one game family.

## (c2246) Can the reconstruction loss of a simplified linear featurizer favor well-conditioned feature arrangements over recovering the true contributions of poorly conditioned ones?
- kind: move
- shown to readers: In a simplified linear setting, reconstruction loss can favor merged or tilted feature arrangements over true ones, bearing on whether training objectives explain SAEs' incomplete features.
- raw reason: The candidate shows, in a simplified setting, that the reconstruction objective itself can favour merged or tilted arrangements over the true features, which partly answers the raised question's 'suboptimal training objectives' explanation even though it does not test answerability.

## (c2247) Can treating features as nonlinear manifolds, rather than their linear spans, make decompositions of superposed features substantially better conditioned?
- kind: move
- shown to readers: Manifold-based decompositions are never worse conditioned than linear-span ones and are well conditioned where spans are ill-posed, supporting manifolds as the basic unit of representation.
- raw reason: Showing that manifold-based decompositions are never worse conditioned than linear-span ones, and are well conditioned where spans are ill-posed, is concrete evidence that manifold-unit featurization is feasible and advantageous, so it partially answers the raised question.

## (c2248) Is the decomposition of data into contributions from a dictionary of generically embedded smooth manifolds unique, with the active blocks determined by the data?
- kind: move
- shown to readers: Uniqueness of a data-determined decomposition into generic smooth manifolds provides identifiability, a precondition for featurization that takes manifolds as the basic unit of representation.
- raw reason: Proving that decomposition into a dictionary of generic smooth manifolds is unique and data-determined gives identifiability, a precondition for any featurization that treats manifolds as the basic unit, so it partially answers the raised question.

## (c2262) How sparse are attention neurons, and how much do weakly activating neurons matter to model predictions compared with how well they can be interpreted?
- kind: move
- shown to readers: It measures what weak activations add: removing them from attention query/key neurons costs about half as much as removing equally large random ones, leaving gate-closed cases open.
- raw reason: The candidate directly measures what weak activations contribute: removing them from attention query/key neurons costs about half as much as removing random activations of equal magnitude, which partially answers the raised question even though it is limited to attention neurons and leaves gate-closed double-negative activations open.

## (o1069) How does a hierarchical relationship between features, such as a parent feature that is active whenever its child is, lead sparsity-based decompositions to absorb the parent into the child, and which feature statistics control this?
- kind: group
- shown to readers: Studies of hierarchical features show sparse autoencoders absorbing parent features into child ones, while the controlling statistics and the hierarchy-versus-overlap distinction remain open.
- raw reason: Grouping these shows that absorption is established for hierarchies, but the controlling statistics and the hierarchy-versus-overlap distinction remain open across architectures and training variants.

## (o1070) How do correlated or co-occurring features cause sparse decompositions to split one feature into many or to hedge by mixing components of several features, and when is each outcome expected?
- kind: group
- shown to readers: Side by side, these ask whether splitting and hedging come from one co-occurrence mechanism, and whether splits seen in real models are true separations or mixing of correlated features.
- raw reason: Grouping these exposes whether splitting and hedging share one co-occurrence mechanism, and whether reported splits in real models are true separations or correlated-feature mixing.

## (o1071) How does dictionary width change the extent of feature splitting and absorption, and does a larger dictionary remove these failures or make them worse?
- kind: group
- shown to readers: These compare how dictionary width affects splitting and absorption across synthetic data, transcoders and vision models, and whether aggregate quality gains hide growing absorption.
- raw reason: Grouping these compares width effects across synthetic data, transcoders and vision models, and checks whether aggregate quality gains hide growing absorption.

## (o1072) How can concept supervision make each concept occupy a single latent, instead of being split into fragments or entangled with other concepts?
- kind: group
- shown to readers: These test whether concept supervision gives each concept one latent rather than fragments or entanglement, including a downstream erasure test and the open case of multi-dimensional concepts.
- raw reason: Brings together the direct splitting and entanglement tests, a downstream erasure test, and the open gap on multi-dimensional concepts, which the flat list hid.

## (o1073) How can concept supervision be added to a dictionary objective while preserving reconstruction fidelity and general performance?
- kind: group
- shown to readers: These look at what supervision costs in reconstruction and information, comparing post hoc, architectural and loss-based ways of adding concept labels to a dictionary.
- raw reason: Groups the work measuring or avoiding the reconstruction and information cost of supervision, comparing post hoc, architectural and loss-based approaches.

## (o1074) How well do sparse dictionary latents separate distinct voice, sound and musical concepts from one another in the internal representations of audio foundation models?
- kind: group
- shown to readers: Three audio studies test concept separation with different measures (attribute informativeness and completeness, erasure cost, supervised splitting), covering speech and music unevenly.
- raw reason: Groups three papers' separate disentanglement tests (attribute informativeness and completeness, concept erasure cost, and supervised splitting of music representations), which shows that the evidence uses different measures and covers speech and music unevenly.

## (o1075) To what extent can sparse dictionary latents in audio foundation models be used to causally steer model behaviour or generated audio in a targeted, verifiable way?
- kind: group
- shown to readers: Steering tests in speech and music sit alongside the open question of steering general-sound attributes, showing that causal steering evidence is thin outside speech and music.
- raw reason: Puts the speech and music steering tests together with the open gap on steering general-sound attributes, so it is visible that steering evidence is thin outside speech and music.

## (o1076) How can concepts present in one vision model but absent from other vision models be found by comparing the concepts each model has learned?
- kind: group
- shown to readers: Three vision-model studies each find model-specific concepts by comparing concept sets across models, yet there is no shared account of how well each comparison works.
- raw reason: Grouping these three vision-model studies shows that they all find model-specific concepts by comparing models' concept sets, with no shared account of how well each comparison works.

## (o1077) How can a jointly trained dictionary over two models be built so that the latents exclusive to one model are cleanly isolated and interpretable?
- kind: group
- shown to readers: These compare designs for isolating model-exclusive latents in a joint dictionary: norm-difference criteria, partitioned dictionaries, and a reduced sparsity penalty on shared features.
- raw reason: Grouping these shows that the work centers on how to isolate exclusive latents (norm-difference criteria, partitioned dictionaries, reduced sparsity penalty on shared features), which lets the isolation designs be compared directly.

## (o1078) What do the concepts found only in one model represent, and what behavior do they cause?
- kind: group
- shown to readers: These interpret what model-specific concepts represent and tie them to behavior, which is a separate matter from how such concepts are found.
- raw reason: Grouping these shows how model-specific concepts are interpreted and tied to behavior, which is separate from how they are found.

## (o1079) How can the concepts that fine-tuning or adaptation adds to a model be isolated and compared with the concepts the original model already had?
- kind: group
- shown to readers: These show several ways to isolate what fine-tuning adds: dictionaries on activation differences, alignment with base-model dictionaries, and partitioned joint dictionaries.
- raw reason: Grouping these shows several ways to isolate what fine-tuning adds (dictionaries on activation deltas, alignment with base-model dictionaries, partitioned joint dictionaries).

## (o1080) How does the interpretability of learned replacement units, such as sparse-autoencoder features, compare with that of neurons, and how do unit-set size, layer and scoring method change the comparison?
- kind: group
- shown to readers: Studies reach conflicting verdicts on whether learned features or neurons are more interpretable, so they sit with the question of which methodological choices explain the conflict.
- raw reason: Grouping these shows that the studies reach conflicting verdicts on interpretability, and the gap question asks which methodological choices explain that conflict.

## (o1081) How monosemantic and concept-separable are learned replacement units compared with neurons, and with other ways of making neurons sparse or split?
- kind: group
- shown to readers: Monosemanticity of learned units, sparsified neurons and split neurons has not yet been compared on shared models and metrics, so these studies are set side by side.
- raw reason: Grouping these shows that monosemanticity has not yet been compared on shared models and metrics across SAEs, transcoders and sparsified or split neurons.

## (o1082) How much causal influence and downstream usefulness do learned replacement units have compared with neurons, for example in ablation, effect prediction, probing and steering?
- kind: group
- shown to readers: Side by side, these comparisons show learned units beating neurons on ablation and automated scores but not at locating known causal variables, with open questions on layers and baselines.
- raw reason: Grouping these exposes the contrast between learned units' advantage on ablation and automated scores and their lack of advantage at localizing known causal variables, along with open questions about depth and baseline choice.

## (o1083) How does the comparison between learned dictionary units and neurons differ in image and diffusion models compared with language models?
- kind: group
- shown to readers: These separate how modality, human versus automated evaluation and neuron basis shape the learned-unit versus neuron comparison in image and diffusion models compared with language models.
- raw reason: Grouping these separates the effects of modality, human versus automated evaluation and neuron basis, which a flat list mixes together.

## (o1084) How effectively can sparse dictionary latents in vision and other non-language transformers be used to edit or steer model predictions toward chosen classes or outputs?
- kind: group
- shown to readers: Editing, ablation and sign-based control tests sit together so their evidence on causal effect can be compared across vision, audio and other tasks.
- raw reason: Groups the causal tests, covering editing, ablation and sign-based control, so their evidence about causal effect can be compared across tasks and modalities.

## (o1085) How does specialising a sparse dictionary's training data to a particular domain change its coverage of rare, domain-specific concepts, and what does it cost in coverage of general concepts?
- kind: group
- shown to readers: Domain-specific training is tested across several domains and tasks, while how the domain-to-general data mix trades off against general-concept latents is raised only by one open question.
- raw reason: Grouping these shows that domain-specific training is tested across several domains and tasks, while the question of how the domain/general mix trades off against general-concept latents is only raised by the gap question.

## (o1086) How can the helpful global connections between features be separated from ineffective or interfering ones, so that a sparse set of weights carries the computation?
- kind: group
- shown to readers: Measuring, pruning and filtering global feature-to-feature weights sit with open questions on the right basis and competition effects, which makes the gaps in reading circuits from sparse weights stand out.
- raw reason: Brings together the measurement, pruning and filtering of virtual weights with the open questions about the right basis and about competition effects, so the gaps in reading circuits from sparse weights stand out.

## (o1087) How should a shared sparse dictionary choose or weight which layers' activations it is trained on, and how does that choice shape the features it learns?
- kind: group
- shown to readers: Learned routing, analysis of router weights and per-token gradient-based layer selection sit side by side, showing how the choice of layers is made and how it should be assessed.
- raw reason: Puts learned routing, analysis of router weights, and per-token gradient-based selection side by side, which exposes how layer choice is made and how it should be assessed.

## (o1088) How much of a model's behavior-relevant computation is carried by the part of activations that sparse dictionaries fail to reconstruct?
- kind: group
- shown to readers: These studies come from different settings but all ask whether behavior or concept information sits in the part of activations the dictionary fails to reconstruct, rather than in its latents.
- raw reason: Groups studies from different settings that each ask whether behavior or concept information sits in the residual instead of the latents.

## (o1089) How does the choice of sparsity mechanism affect the monosemanticity and interpretability of learned latents at matched reconstruction quality?
- kind: group
- shown to readers: Evidence on interpretability from sparsity penalties and from selection rules comes from different settings and has not been tied together, so these questions sit side by side.
- raw reason: Grouping shows that penalty-based and selection-rule-based evidence on interpretability comes from different settings and has not been tied together.

## (o1090) How does the sparsity mechanism, including its encoder score, selection rule and penalty form, affect how well latents support probing and other downstream uses?
- kind: group
- shown to readers: Probing gains are reported for changes to encoder scoring and penalties, and seeing them together exposes the open question of whether firing-frequency penalties affect probing or steering.
- raw reason: Grouping shows that probing gains are reported for scoring and penalty changes, and exposes the open question of whether firing-frequency penalties affect probing or steering.

## (o1091) How can the way natural-language explanations of sparse dictionary latents are produced be improved so that the explanations are more accurate and faithful to what the latents do?
- kind: group
- shown to readers: Each route to better explanations has few studies, but together they span four papers and reveal a missing comparison of agentic and trained explainers under one shared faithfulness measure.
- raw reason: Each improvement route has only two children, but together they span four papers and expose the missing comparison (o735) of agentic and trained explainers under one faithfulness measure.

## (o1092) How robust is steering with sparse dictionary latents to choices of layer, steering strength, sparsity and the description used to select features?
- kind: group
- shown to readers: Robustness and replication checks on feature steering are collected here, showing how sensitive steering conclusions are to the configuration used.
- raw reason: Groups the robustness and replication checks, which expose how sensitive steering conclusions are to configuration.

## (o1093) How well do sparse dictionary latents support steering, data selection, retrieval and error detection in vision-language models compared with non-decomposition baselines?
- kind: group
- shown to readers: Steering, data filtering and retrieval studies in vision-language models are gathered so their comparisons against non-decomposition baselines can be read together.
- raw reason: Groups the vision-language steering, filtering and retrieval studies so their baseline comparisons can be read together.

## (o1094) How well do sparse dictionary latents support defending language models against jailbreaks and other safety failures compared with other steering, filtering and guard methods?
- kind: group
- shown to readers: Placing the jailbreak-defense and safety-concept studies together helps show whether safety gains come from latents that encode harm or from surface effects.
- raw reason: Exposes whether safety gains come from the latents encoding harm or from surface effects.

## (o1095) How reliable, unbiased and reproducible are automated interpretability scores produced by language or vision-language model pipelines?
- kind: group
- shown to readers: Proposed scoring pipelines are set beside open questions on the reliability, bias and confounds of automated interpretability scores, which were previously scattered.
- raw reason: Puts the scoring-pipeline proposals next to the open reliability, bias and confound questions that the flat list scattered.

## (o1096) How can the faithfulness and specificity of natural-language explanations of latents be established, including across languages, domains and surface forms?
- kind: group
- shown to readers: Work on whether explanations capture a latent's actual content is gathered in one place, covering specificity and consistency across languages, domains and surface forms.
- raw reason: Gathers the work on whether explanations capture a latent's actual content, which the long list left spread out.

## (o1097) How can the sensitivity, coverage and blind spots of sparse dictionary latents be measured, so that evaluation covers what latents miss as well as what they show?
- kind: group
- shown to readers: Interpretability alone says little about how sensitive latents are or what they miss, so related questions on sensitivity, coverage and blind spots are brought together.
- raw reason: Shows that interpretability alone says little about sensitivity and coverage, and brings together the related gap questions.

## (o1098) How can the causal and functional significance of sparse dictionary latents be evaluated by their effects on a network's computation?
- kind: group
- shown to readers: Intervention-based measures sit with open questions on protocol sensitivity and how causal effects should be reported, all judging latents by what they do to a network's computation.
- raw reason: Groups the intervention-based measures with the open questions on protocol sensitivity and how causal effects should be reported.

## (o1099) How can the rule that selects or gates active latents be designed so that sparse dictionaries reach lower reconstruction error at a given sparsity?
- kind: group
- shown to readers: Side by side, these show which selection and activation choices actually lower reconstruction error and which, such as adding noise before selection, make it worse.
- raw reason: Grouping these shows which selection and activation choices actually lower reconstruction error and which, such as noise before selection, hurt it.

## (o1100) How can the encoder that infers sparse latents be improved, for example by iterative or sparse-coding inference, so it recovers more of the activation than a single-step map?
- kind: group
- shown to readers: These studies of iterative and sparse-coding encoders separate encoder-side inference error from dictionary quality, and expose the open question of encoders that anticipate feature interference.
- raw reason: Grouping these separates encoder-side inference error from dictionary quality and exposes the open question of encoders that anticipate feature interference.

## (o1101) How can training procedures, initialisation and regularisation be set so that sparse dictionaries reach low reconstruction error without dead or underused latents?
- kind: group
- shown to readers: Remedies for dead latents and poor optimisation, which were evaluated separately, are compared here, covering training schemes, initialisation and regularisation.
- raw reason: Grouping these compares remedies for dead latents and poor optimisation that were evaluated separately.

## (o1102) How can dictionary architecture, such as nested granularities, ensembles or mixtures of sub-dictionaries, be organised to lower reconstruction error for a given total size?
- kind: group
- shown to readers: Nested, ensembled and mixture designs are compared side by side, which exposes the untested question of combining different architectures.
- raw reason: Grouping these compares nested, ensembled and mixture designs and exposes the untested question of combining different architectures.

## (o1103) How can transcoders and other layer-level sparse replacements of MLP components be designed to reconstruct layer outputs more faithfully?
- kind: group
- shown to readers: Side by side, these show which additions (skip paths, expert mixtures, cross-layer pooling) reduce transcoder error, and expose the open question of what a skip connection contributes.
- raw reason: Grouping these shows which additions (skip paths, expert mixtures, cross-layer pooling) reduce error, and exposes the open question of what a skip connection contributes.

## (o1104) How can the faithfulness of sparse-dictionary reconstructions be assessed and improved beyond activation-level reconstruction error, including the residual error and downstream behaviour?
- kind: group
- shown to readers: Measuring faithfulness, analysing the residual, adapting the model and training for behaviour all bear on whether sparse reconstructions faithfully capture the model's computation.
- raw reason: Grouping these goals shows how measurement, residual analysis, model adaptation and behaviour-targeted objectives together bear on faithfulness.

## (o1105) How do decomposition and readout methods recover superposed features, and under what conditions can they do so reliably?
- kind: group
- shown to readers: Recovery guarantees, readout capacity and feature geometry are usually studied apart, yet together they show when superposed features can be reliably recovered.
- raw reason: Connects recovery guarantees, readout capacity and feature geometry, which are usually treated separately.

## (o1106) How do superposition and its onset depend on model scale and architecture, such as width, depth, topology and expert structure?
- kind: group
- shown to readers: Side by side, results from graph, mixture-of-experts, time-series and generative models show how superposition depends on architecture and where that dependence is untested.
- raw reason: Compares results across graph, mixture-of-experts, time-series and generative-model settings, which reveals where architecture dependence is untested.

## (o1107) What downstream consequences does superposition have for model robustness, editing, learning, reasoning and efficiency?
- kind: group
- shown to readers: Claims about superposition's effects on vulnerability, forgetting, editing, control and compression sit together, making clear which have been tested and which remain conjecture.
- raw reason: Brings together causal claims about vulnerability, forgetting, editing, control and compression, so it is visible which are tested and which are only conjectured.

## (o1108) How can training objectives that use causal effects or gradients, rather than activation sparsity alone, make dictionary latents reflect features the network actually uses?
- kind: group
- shown to readers: These works all use causal or gradient signals as the training target for dictionaries, and together show how rarely they test whether this avoids feature splitting and absorption.
- raw reason: Groups the work that uses causal or gradient signals as the training target, and shows how little of it tests whether it avoids splitting and absorption.

## (o1109) How does changing what a dictionary is trained to reconstruct, or the geometry and loss it is trained in, affect the interpretability and recovery of its latents?
- kind: group
- shown to readers: Transcoders, alternative reconstruction losses and readout-gain or whitening geometry sit side by side, revealing the open question of which data properties decide which choice works.
- raw reason: Puts the work on transcoders, alternative reconstruction losses and readout-gain or whitening geometry side by side, and exposes the open question of which data properties decide which choice works.

## (o1110) How can penalties that decorrelate latents or reduce overlap between feature directions improve the interpretability of decompositions and reduce redundancy and absorption?
- kind: group
- shown to readers: Orthogonality, decorrelation and co-activation penalties all aim to reduce feature overlap, and seeing them together shows that a global decorrelation loss has not been tested.
- raw reason: Brings together the orthogonality, decorrelation and co-activation penalties, which a flat list hides, and shows that a global decorrelation loss is untested.

## (o1111) How well do sparse dictionary methods carry over to vision transformers and vision-language models, in sparsity levels, the features they find, and their use for steering and interpretation?
- kind: group
- shown to readers: Work on vision transformers and vision-language models is gathered to cover sparsity, feature content, steering and tooling, and to expose gaps on patch size and steering near output layers.
- raw reason: Gathers the vision and vision-language work on sparsity, feature content, steering and tooling, and exposes open gaps on patch size and steering near the output layers.

## (o1112) How well do sparse dictionary methods carry over to image and 3D generative models, giving interpretable latents whose causal effect on generated content can be measured and compared?
- kind: group
- shown to readers: Studies that discover, ablate and add latents in image and 3D generators sit together because they share the aim of measuring causal effects in a comparable way.
- raw reason: Groups work on discovering, ablating and adding latents in generators with the goal on comparable causal measurement.

## (o1113) How well do sparse dictionary methods carry over to diffusion, state-space and other non-autoregressive or recurrent sequence models, and what do their features capture?
- kind: group
- shown to readers: Diffusion, state-space and recurrent models share iterative or recurrent computation, so work on how sparse features reconstruct, steer and behave in them is kept together.
- raw reason: Groups the work on how sparse features reconstruct, steer and behave in iterative and recurrent sequence models, separate from the causal-test questions.

## (o1114) How well do sparse dictionary methods carry over to biological, clinical and scientific models, giving latents that match domain concepts and hold up against domain measures?
- kind: group
- shown to readers: Domain studies in biology, medicine and science are collected to show whether sparse latents match domain concepts, and they reveal gaps on causal use of features and on what specific features mean.
- raw reason: Gathers the many domain studies and exposes gaps on causal use of features and on what specific features correspond to.

## (o1115) How well do sparse dictionary methods carry over to speech and audio models, recovering acoustic concepts as interpretable, causally meaningful latents?
- kind: group
- shown to readers: Speech and audio studies share the aim of recovering acoustic concepts as disentangled, interpretable latents, so they are best read together.
- raw reason: Groups the speech and audio work, which shares aims of recovering acoustic concepts and disentangled latents.

## (o1116) How can the meaning and function of learned features, such as SAE or transcoder latents, be read from the network's weights alone, without running a dataset through the model?
- kind: group
- shown to readers: Several papers read a feature's role through weight projections without running data, and putting them together lets their dependence on layer depth and architecture be compared.
- raw reason: Shows that several papers read feature roles through weight projections, and lets their layer-depth and architecture dependence be compared.

## (o1117) How can the function of individual weights or weight-derived directions be described and checked against their causal effects, without relying on manual inspection?
- kind: group
- shown to readers: Routes for describing what individual weights do share open issues of expressiveness, robustness under distribution shift and causal validation, so they are best compared together.
- raw reason: Groups the weight-level description routes, exposing shared open issues of expressiveness, robustness under distribution shift and causal validation.

## (o1118) How can singular or eigen-directions of weight matrices and tensors be turned into faithful, interpretable components of a network's computation?
- kind: group
- shown to readers: Bilinear diagonalisation and singular-direction masks face the same problem of making weight directions interpretable while relaxing orthogonality, so they are considered together.
- raw reason: Shows that bilinear diagonalisation and singular-direction masks face the same problem of interpretability and relaxing orthogonality.

## (o1119) How can gradient-, kernel- and data-linked decompositions of parameter space isolate interpretable behaviors and circuits in a network?
- kind: group
- shown to readers: Neural tangent kernel, susceptibility, Fisher and update-direction approaches share one aim and leave common gaps in theory, circuit isolation and including the data.
- raw reason: Shows that NTK, susceptibility, Fisher and update-direction routes share one aim and leave common gaps in theory, circuit isolation and data inclusion.

## (o1120) What assumptions about linear representation do sparse dictionary learning methods build in, and how well do they describe how networks organize concepts?
- kind: group
- shown to readers: Formal accounts of linear representation placed beside token-direction findings show whether the assumptions behind sparse dictionary learning are actually tested or only asserted.
- raw reason: Putting the formal accounts (bilevel, tensor product, linear-map) beside the token-direction findings shows whether the assumptions are tested or only asserted.

## (o1121) How do nonlinear encoders and decoders for sparse dictionary learning compare in reconstruction, interpretability and recovery of nonlinear concepts?
- kind: group
- shown to readers: Nonlinear encoder and decoder designs are gathered because, studied separately, they have not been compared with one another on the same model activations.
- raw reason: Putting the separate nonlinear designs together exposes that they have not been compared on common activations.

## (o1122) What determines the global shape of feature space, and how does it differ across layers and from the geometry of the underlying activations?
- kind: group
- shown to readers: Empirical, theoretical and consistency-based work on the global shape of feature space is combined, and it shows that nonlinear transport between contexts remains untested.
- raw reason: Puts empirical, theoretical and consistency-based work on global geometry together, and shows that nonlinear transport remains untested.

## (o1123) How can features be grouped into coherent modules, clusters or manifolds, and do these groups reflect how the network uses them and how the data is organised?
- kind: group
- shown to readers: Ways of forming feature groups by similarity, interaction, co-occurrence or manifold structure are compared, showing where causal or behavioural checks of the groups are missing.
- raw reason: Compares ways of forming groups (similarity, interaction, co-occurrence, manifolds) and shows where causal or behavioural validation of the groups is missing.

## (o1124) How can hierarchical parent-child, tree or lattice structure among features be learned, validated and evaluated in a decomposition?
- kind: group
- shown to readers: Work on recovering, learning and evaluating feature hierarchies sits together here, which exposes open gaps on base-dictionary limits, scaling, and whether some structure is non-hierarchical.
- raw reason: Gathers the hierarchy work and exposes open gaps on limits from the base dictionary, scaling, and whether some structure is non-hierarchical.

## (o1125) How can interference, overlap and compositional structure among co-active features be measured and made explicit in a decomposition?
- kind: group
- shown to readers: These questions all ask how features combine, through interference, shared atomic components and signed opposition, rather than where each feature sits.
- raw reason: Brings together work on interference, shared atomic components and signed opposition, which all concern how features combine rather than where they sit.

## (o1126) How well do features, probes, steering vectors and circuits transfer across models that differ in size, architecture or training?
- kind: group
- shown to readers: Seen together, transfer of single features, probes, steering vectors and circuits across models shows how far sharing reaches beyond static similarity between models.
- raw reason: Grouping sets transfer of single features beside transfer of circuits and unseen checkpoints, showing how far sharing extends beyond static similarity.

## (o1127) How is the content of a single neuron organized internally, in terms of distinct sub-dimensions or modes, and what determines which of them a given activation expresses?
- kind: group
- shown to readers: Placed together, these questions show whether a neuron's mixed content splits into a few separable modes or sub-dimensions, and how that organization relates to polysemy.
- raw reason: Grouping these exposes whether neuron-level mixing is organized into a few separable modes and how that organization relates to polysemy.

## (o1128) How does a unit's degree of entanglement affect its behavior when it is intervened on, for example by pruning, masking, amplifying, editing or ablating it?
- kind: group
- shown to readers: Side by side, these show how a unit's entanglement relates to what happens when it is pruned, masked, amplified, edited or ablated, and which links remain untested.
- raw reason: Grouping these shows how entanglement relates to intervention effects across several kinds of intervention, and which links are still untested.

## (o1129) When are individual neurons the right unit of representation, and when are basis-aligned dimensions or distributed patterns across many neurons a better one?
- kind: group
- shown to readers: These questions together probe how often a single neuron is the wrong unit, and how co-firing neurons might jointly cover more features than there are neurons.
- raw reason: Grouping these exposes how often the neuron is the wrong unit and how co-firing neurons might jointly cover more features than there are neurons.

## (o1130) How can a sparse dictionary's coverage of the concepts a model uses be measured, and what determines why some of those concepts end up with no latent?
- kind: group
- shown to readers: Coverage measurements and explanations of why some concepts get no latent belong together, and they raise the open question of whether feature splitting explains limited coverage.
- raw reason: Pulls together the coverage measurements and the theory and empirical accounts of absence, and exposes the open question of whether feature splitting explains limited coverage.

## (o1131) How can a sparse dictionary be adapted to a changed model or shifted activations while remaining faithful to what the model computes?
- kind: group
- shown to readers: These questions cover adapting a dictionary's decoder, the still-open case of adapting its encoder, and how a fixed dictionary degrades when the model changes.
- raw reason: Brings together decoder-side adaptation, the open question of encoder adaptation, and the study of degradation under model changes.

## (o1132) How can the number of active latents be set per input, rather than fixed in advance, so that sparse dictionaries reconstruct better at a given average sparsity?
- kind: group
- shown to readers: These questions from different papers all replace a fixed per-input number of active latents with an adaptive one, aiming for better reconstruction at the same average sparsity.
- raw reason: Four children from different papers all replace a fixed per-input k with an adaptive number of active latents, so they form a coherent sub-aim within a goal that now has 19 children.

## (o1133) How can sparse mixtures of experts, whether linear or nonlinear, be designed as layer-level replacements of MLP layers so that they reconstruct the layer faithfully at modest parameter cost?
- kind: group
- shown to readers: All of these study sparse mixtures of experts as layer-level stand-ins for MLP layers, asking how faithfully they reconstruct the layer at modest parameter cost.
- raw reason: These four closed questions, from two papers, all study sparse expert mixtures as layer-level MLP replacements, while the remaining children concern skip connections, other architectures and selection rules.

## (o1134) How can attention layers be replaced or decomposed into sparse units, such as heads, transcoder features or parameter components, that are interpretable and recover known attention mechanisms?
- kind: group
- shown to readers: Each of these tests a different way of breaking attention computation into interpretable sparse units, such as heads, transcoder features or parameter components.
- raw reason: These closed questions, from four papers, each test a different way of decomposing attention computation into interpretable units, whereas the other children are about describing features, keys and values, or query-key formation.

## (o1135) How can features or activations from several layers be grouped into coherent cross-layer components, and do those components work as functional units for steering, ablation and interpretation?
- kind: group
- shown to readers: These questions form and test groups of features or codebook concepts across layers, asking whether such groups work as units for steering, ablation and interpretation.
- raw reason: These closed questions from two papers all form and test cross-layer feature groups or codebook concepts, which is a narrower aim than the goal as a whole.

## (o1136) How can multilinear layers, such as tensor-network or bilinear forms, be used to build performant architectures whose weights admit exact analysis and yield interpretable units?
- kind: group
- shown to readers: These questions all test whether tensor-network or bilinear-style layers give weights that can be analysed exactly and yield interpretable units.
- raw reason: These three closed questions, from two papers, all test whether tensor-network or bilinear-style layers give exactly analysable weights, while the rest of the goal's children address attention or nonlinearity removal.

## (o1137) How can sparse coders whose hidden activations are binary or low-precision be trained and decoded so that they keep reconstruction error low?
- kind: group
- shown to readers: All three concern binary or low-precision sparse coders, looking at how to train and decode them so that reconstruction error stays low.
- raw reason: These three closed questions from at least two papers all concern the reconstruction cost and training of binary sparse coders, and together form a coherent narrower aim.

## (o1140) How far can sparse autoencoders trained on text be reused to interpret visual inputs to vision-language models, and what determines how well their features apply to image activations and localize concepts in patches?
- kind: group
- shown to readers: Together these studies show how far a text-trained sparse autoencoder can be reused on images, from classifying and aligning visual tokens to localizing concepts in patches.
- raw reason: Groups the work on applying a text SAE to image activations, aligning visual tokens to it, and checking patch-level localization, which shows how much reuse has been tested and under what conditions.

## (o1141) What do the latents of sparse dictionaries represent in vision-language models, and how do visual and semantic content appear, merge and depend on the image input across layers?
- kind: group
- shown to readers: These studies read out what vision-language model latents encode, comparing feature types, layers and the presence or absence of the image input.
- raw reason: Groups the studies that read out what latents encode, across feature types, layers and image presence.

## (o1142) How can transcoders be used to trace circuits in vision-language models, and how faithful are the resulting attributions compared with those from sparse autoencoders?
- kind: group
- shown to readers: Transcoder circuit tracing in vision-language models, its case studies and its faithfulness comparison with sparse autoencoders sit together, showing how circuit analysis is validated.
- raw reason: Groups the circuit-tracing method, its case studies and the comparison of attribution faithfulness, showing how circuit analysis has been validated.

## (o1143) How well do features from sparse decompositions support sparse, few-shot and out-of-distribution probing compared with raw-activation linear probes and standard sparse autoencoders?
- kind: group
- shown to readers: Side by side, these compare alternative sparse decompositions on shared sparse, few-shot and out-of-distribution probing tasks, so differences between methods become visible.
- raw reason: Grouping these compares alternative decompositions on shared sparse, few-shot and OOD probing tasks, so differences between decomposition methods become visible.

## (o1144) How well do sparse dictionary latents recover domain-specific information, such as syntax, code roles, music, vision, video or financial regimes, compared with raw-activation or task-specific baselines?
- kind: group
- shown to readers: Domain-specific tests, from syntax to music and finance, sit together to show which were checked against raw-activation or task baselines and which lack lexical or chance controls.
- raw reason: Grouping these shows which specialized domains have been tested against raw-activation or task-specific baselines and which lack controls such as lexical or chance baselines.

## (o1145) How does steering with sparse dictionary latents compare with prompting, finetuning and other representation-based baselines when all are evaluated on a shared steering benchmark?
- kind: group
- shown to readers: Benchmark comparisons of sparse-feature steering with prompting, finetuning and other baselines show results hinge on feature selection and labelling, with few-example comparisons still thin.
- raw reason: Grouping these shows that the benchmark evidence depends on feature selection and labelling choices, and that the comparison with few-example probes and contrastive directions is still thin.

## (o1146) How can a fixed-k (top-k) selection rule for active latents be designed so that sparse dictionaries reconstruct better than penalty-based sparsity at the same number of active latents?
- kind: group
- shown to readers: Studies testing top-k selection against penalty-based sparsity, or against other selection scopes, sit together to show the shrinkage explanation and refinements to the selection step.
- raw reason: Four papers test top-k selection against penalty-based sparsity or against other selection scopes, so grouping them shows both the shrinkage explanation and the refinements to the selection step.

## (o1147) How well can sparse dictionary latents steer the generated outputs of vision-language models, and what limits the precision and stability of that steering compared with simpler intervention baselines?
- kind: group
- shown to readers: Steering studies for vision-language models sit together: most test whether it works, while few probe its limits such as strength, concept type and layer, leaving imprecision unexplained.
- raw reason: Putting the six steering children side by side shows that most test whether steering works, while only a few examine its limits (strength, concept type, layer), which exposes the gap on explaining imprecision.

## (o1148) How well can sparse dictionary latents support retrieval and editing in the joint embedding space of vision-language models, compared with non-decomposition baselines?
- kind: group
- shown to readers: Embedding-space uses such as closing the modality gap, composed retrieval and concept-guided search are tested in different settings, and not always against non-decomposition baselines.
- raw reason: Grouping these shows that embedding-space uses (closing the modality gap, composed retrieval, concept-steered search) are tested in different settings and not all against non-decomposition baselines.

## (o1149) How effectively can steering with sparse autoencoder features defend language models against jailbreak attacks across models and attack settings, without harming helpfulness?
- kind: group
- shown to readers: These tests of steering defenses against jailbreaks vary models, attack access levels and feature-explanation quality, showing how far the defense has been checked.
- raw reason: Grouping shows how far steering defenses have been tested across models, attack access levels and feature-selection quality, separately from the questions about what the features encode.

## (o1150) To what extent do sparse autoencoder features involved in handling harmful requests encode harmful intent or content, rather than surface cues such as position or wording?
- kind: group
- shown to readers: These checks ask whether features and steering reflect real recognition of harm rather than surface cues like position or wording, or a mere shift toward benign-looking states.
- raw reason: Brings together the checks on whether steering and feature activations reflect real harm recognition, which the flat list spread among defense and detection children.

## (o1151) How can safety-relevant features or directions in language models be located and causally validated through suppression or steering?
- kind: group
- shown to readers: Work on locating safety-relevant features and directions and validating them by suppression or steering sits together, showing how methods and coverage differ.
- raw reason: Exposes how the work on finding and intervening on safety features differs in method and coverage, apart from the defense evaluations.

## (o1152) How well do interventions on sparse dictionary features, such as amplifying or ablating them, produce targeted, causally meaningful changes in the behavior of diffusion, recurrent and state-space sequence models?
- kind: group
- shown to readers: Intervention studies on diffusion, recurrent and state-space models address the same question, with positive steering and null ablation results and different handling of controls.
- raw reason: Putting the four intervention studies together shows that the positive steering results and the null ablation results address the same question across different architectures, and that controls are handled differently in each.

## (o1153) How does the architecture of a sparse dictionary, including its activation function and encoder-decoder structure, affect how useful its latents are for downstream tasks such as probing, concept removal and steering?
- kind: group
- shown to readers: Architecture comparisons sit together because each paper uses different baselines, making it unclear whether gains from new activation functions or structures hold across tasks.
- raw reason: Putting the architecture comparisons together shows that each paper benchmarks against a different set of baselines, so it is unclear whether the gains are consistent across architectures or tasks.

## (o1154) How do training objective choices, such as added loss terms or constraints on the dictionary, affect how useful its latents are for downstream tasks?
- kind: group
- shown to readers: Training-objective changes such as extra losses or constraints are tested on different benchmarks and base autoencoders, so their effects cannot yet be compared directly.
- raw reason: Grouping the objective modifications shows they are tested on different benchmarks and base SAEs, so their effects cannot yet be compared directly.

## (o1155) How can information-theoretic training objectives extract interpretable features from network activations while avoiding dense, dead or redundant latents?
- kind: group
- shown to readers: Entropy-based and InfoMax-style objectives sit together, revealing shared failure modes of dense, dead or redundant units and a shared need for reliable entropy estimation.
- raw reason: Grouping these four children from two papers puts the entropy-based and InfoMax-based approaches side by side, so shared failure modes (dense, dead or redundant units) and the shared question of reliable entropy estimation show up, which the flat list hid.

## (o1156) How can the function of individual experts in mixture-of-experts language models be labeled or decoded in natural language, and how can those labels be validated?
- kind: group
- shown to readers: Different ways to label or decode what experts in mixture-of-experts models do sit together, so their validation standards and baselines can be compared.
- raw reason: Three papers propose different labeling or decoding methods, and grouping them allows their validation standards and baselines to be compared.

## (o1157) How can the faithfulness and complexity of a mechanistic explanation be given a precise formal definition, including the notions of explanation and abstraction on which those scores rest?
- kind: group
- shown to readers: Two lines of work give formal definitions of explanation, abstraction and faithfulness from different mathematical starting points, which invites checking whether the definitions agree.
- raw reason: Grouping the children shows that two separate papers build formal definitions of explanation and faithfulness from different mathematical starting points, which invites comparing how well those definitions agree.

## (o1158) How can existing mechanistic interpretability methods be compared within a single framework, in terms of what each method assumes and what kind of claim about a network it supports?
- kind: group
- shown to readers: Methods are unified in three ways (as refinements, by strength of claim, or as special cases of causal abstraction), and these strategies have not been reconciled.
- raw reason: Grouping these children shows three different unification strategies (refinement, claim strength and special-case reductions) that have not been reconciled with each other.

## (o1159) How can a mechanistic description of a neural network be empirically verified as a faithful account of the computation the model actually performs?
- kind: group
- shown to readers: These separate what evidence shows a mechanistic description is faithful from how faithfulness is defined, covering both trained and hand-built networks.
- raw reason: Grouping these children separates the question of what evidence establishes faithfulness from the question of how faithfulness is defined, and it covers both trained and hand-built networks.
