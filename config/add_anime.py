#!/usr/bin/env python3

import json
import subprocess
from pathlib import Path

API_URL = "https://graphql.animethemes.moe/"
CONFIG_PATH = Path("config/anime-list.json")


def load_config():
    if CONFIG_PATH.exists():
        with CONFIG_PATH.open("r", encoding="utf-8") as f:
            config = json.load(f)
    else:
        config = {}

    # Preserve existing selection settings.
    config.setdefault("selection", {
        "strategy": "uniform_anime",
        "openingStrategy": "random"
    })

    config.setdefault("anime", [{}])

    if not isinstance(config["anime"], list):
        raise ValueError("'anime' must be an array in anime-list.json")

    if not config["anime"]:
        config["anime"] = [{}]

    return config


def save_config(config):
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)

    temporary_path = CONFIG_PATH.with_suffix(".json.tmp")

    with temporary_path.open("w", encoding="utf-8") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)
        f.write("\n")

    temporary_path.replace(CONFIG_PATH)


def get_anime_group(config):
    """
    Use the first group object.
    This matches the backend's current config format.
    """
    group = config["anime"][0]

    if not isinstance(group, dict):
        raise ValueError("The first item in 'anime' must be an object.")

    return group


def search_anime(search_term):
    query = """
    query ($search: String!) {
      search(search: $search, first: 20) {
        anime {
          slug
          title {
            english
            romaji
          }
        }
      }
    }
    """

    payload = json.dumps({
        "query": query,
        "variables": {
            "search": search_term
        }
    })

    result = subprocess.run(
        [
            "curl",
            "-sS",
            "--max-time", "25",
            "-X", "POST",
            API_URL,
            "-H", "Content-Type: application/json",
            "-d", payload
        ],
        capture_output=True,
        text=True,
        check=True
    )

    response = json.loads(result.stdout)

    if response.get("errors"):
        print("\nAPI error:")
        for error in response["errors"]:
            print(" -", error.get("message", error))
        return []

    return response.get("data", {}).get("search", {}).get("anime", [])


def display_results(results):
    print("\nMatches:\n")

    for index, anime in enumerate(results, start=1):
        title = anime.get("title") or {}

        english = title.get("english")
        romaji = title.get("romaji")

        if english and romaji and english != romaji:
            display_title = f"{english} ({romaji})"
        else:
            display_title = english or romaji or anime["slug"]

        print(f"{index}. {display_title}")
        print(f"   Slug: {anime['slug']}")

    print("\nSelect one or more results.")
    print("Example: 1,3,5,10")
    print("Enter 0 to cancel.\n")


def parse_choices(user_input, result_count):
    try:
        choices = [
            int(value.strip())
            for value in user_input.split(",")
            if value.strip()
        ]
    except ValueError:
        print("Invalid input. Use numbers separated by commas.")
        return None

    if not choices:
        print("You must select at least one result.")
        return None

    if 0 in choices:
        return []

    if len(set(choices)) != len(choices):
        print("You selected the same result more than once.")
        return None

    if any(choice < 1 or choice > result_count for choice in choices):
        print(f"Choose numbers between 1 and {result_count}.")
        return None

    return choices


def add_selected_anime(config, results, choices):
    group = get_anime_group(config)

    # First selected result determines the category name.
    first_anime = results[choices[0] - 1]
    first_title = first_anime.get("title") or {}

    category_name = (
        first_title.get("english")
        or first_title.get("romaji")
        or first_anime["slug"]
    )

    # Create or retrieve the category.
    if category_name not in group:
        group[category_name] = {
            "alternative_names": [],
            "slugs": []
        }

    category = group[category_name]

    # Migrate an existing category using the old list-of-slugs format.
    if isinstance(category, list):
        category = {
            "alternative_names": [],
            "slugs": category
        }
        group[category_name] = category

    category.setdefault("alternative_names", [])
    category.setdefault("slugs", [])

    added_slugs = []
    existing_slugs = []
    added_names = []

    for choice in choices:
        anime = results[choice - 1]
        title = anime.get("title") or {}
        slug = anime["slug"]

        # Add slug without duplicates.
        if slug not in category["slugs"]:
            category["slugs"].append(slug)
            added_slugs.append(slug)
        else:
            existing_slugs.append(slug)

        # Collect alternative titles.
        for name in (
            title.get("english"),
            title.get("romaji"),
            title.get("native")
        ):
            if (
                name
                and name.casefold() != category_name.casefold()
                and name.casefold() not in {
                    existing.casefold()
                    for existing in category["alternative_names"]
                }
            ):
                category["alternative_names"].append(name)
                added_names.append(name)

    save_config(config)

    print(f"\nCategory: {category_name}")

    if added_slugs:
        print("\nAdded slugs:")
        for slug in added_slugs:
            print(f"  + {slug}")

    if existing_slugs:
        print("\nAlready present:")
        for slug in existing_slugs:
            print(f"  = {slug}")

    if added_names:
        print("\nAdded alternative names:")
        for name in added_names:
            print(f"  + {name}")

    print(f"\nTotal slugs: {len(category['slugs'])}")
    print(f"Total alternative names: {len(category['alternative_names'])}")

    save_config(config)
    print(f"\nSaved to {CONFIG_PATH}")


def main():
    print("================================")
    print("       AnimeThemes Adder")
    print("================================")

    try:
        config = load_config()
    except (OSError, json.JSONDecodeError, ValueError) as error:
        print(f"Could not load config: {error}")
        return

    while True:
        search_term = input(
            "\nAnime to search (or 'q' to quit): "
        ).strip()

        if search_term.lower() in ("q", "quit", "exit"):
            break

        if not search_term:
            continue

        print("\nSearching AnimeThemes...")

        try:
            results = search_anime(search_term)
        except subprocess.CalledProcessError as error:
            print("Could not contact AnimeThemes API.")
            print(error.stderr)
            continue
        except json.JSONDecodeError:
            print("The API returned an invalid response.")
            continue
        except Exception as error:
            print(f"Search failed: {error}")
            continue

        if not results:
            print("No results found.")
            continue

        display_results(results)

        while True:
            user_input = input("Your selection: ").strip()
            choices = parse_choices(user_input, len(results))

            if choices is None:
                continue

            break

        if not choices:
            print("Cancelled.")
            continue

        try:
            add_selected_anime(config, results, choices)
        except (OSError, ValueError) as error:
            print(f"Could not save selections: {error}")

    print("\nGoodbye!")


if __name__ == "__main__":
    main()
