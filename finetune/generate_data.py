"""HUSH — Synthetic Data Generator. Generates 500 realistic college feedback form examples."""
import json, random
from pathlib import Path

NUM_EXAMPLES = 500
OUTPUT = Path(__file__).parent / "synthetic_feedback_data.json"

COURSES = ["Data Structures", "Algorithms", "Database Systems", "Operating Systems", "Computer Networks", "Software Engineering", "Machine Learning", "Web Development", "Computer Architecture", "Discrete Mathematics", "Theory of Computation", "AI", "Cloud Computing", "Cybersecurity", "Mobile Development"]
PROFESSORS = ["Dr. Sharma", "Dr. Patel", "Prof. Reddy", "Dr. Gupta", "Prof. Singh", "Dr. Kumar", "Prof. Nair", "Dr. Joshi"]
ASPECTS_RATING = ["Teaching clarity", "Course content relevance", "Lecture materials quality", "Pace of teaching", "Practical relevance", "Doubt clearing", "Assignment quality", "Lab effectiveness", "Course organization", "Fairness of evaluation"]
ASPECTS_TEXT = ["Suggestions for improvement", "What worked well", "Additional topics desired", "Teaching methodology comments", "Lab/resources feedback"]

DISTS = [[4,4,5,3,4,4,5,4,3,4], [3,3,4,3,4,3,3,4,4,3], [5,5,4,5,4,5,5,4,5,4], [2,3,3,2,3,3,2,3,3,4]]
TEMPLATES = [
    "The course was well-structured. Including more {topic} examples would help.",
    "Appreciated the hands-on approach. More {activity} sessions would enhance learning.",
    "The {aspect} was thorough. More focus on {topic} would benefit placement prep.",
    "Assignments were relevant. More {type} assignments would reinforce concepts.",
    "The instructor explained {topic} well. Case studies from {industry} would add value."
]
TOPICS = ["real-world", "industry", "hands-on", "project-based", "competitive programming", "open source"]
ACTIVITIES = ["coding", "debugging", "pair programming", "code review", "group discussion"]
INDUSTRIES = ["FAANG", "startups", "fintech", "healthcare tech", "e-commerce"]

def gen_form():
    course = random.choice(COURSES)
    prof = random.choice(PROFESSORS)
    rating_fields = [{"type":"rating_1_5","label":a,"id":f"r{random.randint(100,999)}","required":True} for a in random.sample(ASPECTS_RATING, k=random.randint(3,5))]
    text_fields = [{"type":"textarea","label":a,"id":f"t{random.randint(100,999)}","required":False} for a in random.sample(ASPECTS_TEXT, k=random.randint(1,2))]
    fields = rating_fields + text_fields; random.shuffle(fields)
    return {"form_title":f"{course} — {prof} — Student Feedback","course":course,"professor":prof,"fields":fields}

def gen_output(form):
    dist = random.choice(DISTS)
    ratings = {}; texts = {}
    for f in form["fields"]:
        if f["type"]=="rating_1_5": ratings[f["label"]] = random.choice(dist)
        else:
            t = random.choice(TEMPLATES)
            texts[f["label"]] = t.format(topic=random.choice(TOPICS), activity=random.choice(ACTIVITIES), aspect=random.choice(ASPECTS_RATING), type=random.choice(["coding","design","research"]), industry=random.choice(INDUSTRIES))
    out = {}
    if ratings: out["ratings"] = ratings
    if texts: out["text"] = texts
    return out

def main():
    examples = []
    for i in range(NUM_EXAMPLES):
        fi = gen_form(); fo = gen_output(fi)
        examples.append({"instruction":"Fill this student feedback form honestly and diplomatically. Output ONLY valid JSON.","input":json.dumps(fi),"output":json.dumps(fo)})
        if (i+1)%100==0: print(f"  {i+1}/{NUM_EXAMPLES}")
    with open(OUTPUT,"w") as f: json.dump(examples,f,indent=2)
    print(f"Done: {OUTPUT} ({len(examples)} examples)")

if __name__=="__main__": main()
