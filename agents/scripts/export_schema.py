import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pydantic.v1.schema import schema

from repocrew.models import CONTRACT_MODELS


def contract_schema() -> dict:
	result = schema(CONTRACT_MODELS, title="RepoCrewContract")
	result.update(type="object", additionalProperties=False)
	for model in CONTRACT_MODELS:
		properties = result["definitions"][model.__name__]["properties"]
		for field in model.__fields__.values():
			prop = properties[field.alias]
			prop.pop("title", None)
			if field.allow_none:
				options = prop.pop("anyOf", None) or [dict(prop)]
				prop.clear()
				prop["anyOf"] = [*options, {"type": "null"}]
	return result


if __name__ == "__main__":
	print(json.dumps(contract_schema(), indent="\t", ensure_ascii=False))
