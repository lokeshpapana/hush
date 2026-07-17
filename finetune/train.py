"""HUSH — LoRA Fine-Tuning. Trains SmolLM2 360M on synthetic feedback data. ~30 min on single GPU."""
import json, torch
from pathlib import Path
from datasets import Dataset
from transformers import AutoTokenizer, AutoModelForCausalLM, TrainingArguments, BitsAndBytesConfig
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from trl import SFTTrainer

BASE = "HuggingFaceTB/SmolLM2-360M-Instruct"
DATA = Path(__file__).parent / "synthetic_feedback_data.json"
OUT = Path(__file__).parent / "hush-finetuned"
MERGED = Path(__file__).parent / "hush-finetuned-merged"

def main():
    if not DATA.exists(): print(f"ERROR: {DATA} not found. Run generate_data.py first."); return
    with open(DATA) as f: data = json.load(f)
    dataset = Dataset.from_list(data)
    print(f"Loaded {len(dataset)} examples")

    tokenizer = AutoTokenizer.from_pretrained(BASE)
    if tokenizer.pad_token is None: tokenizer.pad_token = tokenizer.eos_token

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16, bnb_4bit_use_double_quant=True)
    model = AutoModelForCausalLM.from_pretrained(BASE, quantization_config=bnb, device_map="auto", trust_remote_code=True)
    model = prepare_model_for_kbit_training(model)

    lora = LoraConfig(r=8, lora_alpha=16, target_modules=["q_proj","v_proj","k_proj","o_proj"], lora_dropout=0.05, bias="none", task_type="CAUSAL_LM")
    model = get_peft_model(model, lora)
    model.print_trainable_parameters()

    def fmt(ex): return tokenizer.apply_chat_template([{"role":"system","content":ex["instruction"]},{"role":"user","content":ex["input"]},{"role":"assistant","content":ex["output"]}], tokenize=False, add_generation_prompt=False)

    args = TrainingArguments(output_dir=str(OUT), per_device_train_batch_size=4, gradient_accumulation_steps=4, num_train_epochs=3, learning_rate=2e-4, warmup_ratio=0.1, logging_steps=10, save_strategy="epoch", fp16=torch.cuda.is_available(), optim="paged_adamw_8bit", report_to="none", remove_unused_columns=False)
    trainer = SFTTrainer(model=model, args=args, train_dataset=dataset, tokenizer=tokenizer, formatting_func=fmt, max_seq_length=1024)
    trainer.train()

    model.save_pretrained(OUT); tokenizer.save_pretrained(OUT)
    merged = model.merge_and_unload(); merged.save_pretrained(MERGED); tokenizer.save_pretrained(MERGED)
    print(f"\nMerged model: {MERGED}")
    print("Next: optimum-cli export onnx --model hush-finetuned-merged --task text-generation hush-onnx/")
    print("Then: cp hush-onnx/*.onnx ../sidecar/models/smollm2-360m-finetuned-q4.onnx")
    print("      cp hush-finetuned-merged/tokenizer.json ../sidecar/models/tokenizer.json")

if __name__=="__main__": main()
