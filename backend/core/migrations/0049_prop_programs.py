import json
from pathlib import Path

from django.db import migrations, models


def load(apps, schema_editor):
    from core.prop_firms import load_programs
    load_programs(apps.get_model("core", "PropProgram"))


class Migration(migrations.Migration):
    dependencies = [("core", "0048_shared_settings")]
    operations = [
        migrations.CreateModel(
            name="PropProgram",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("key", models.CharField(max_length=120, unique=True)),
                ("firm", models.CharField(max_length=80)),
                ("program", models.CharField(max_length=120)),
                ("market", models.CharField(default="cfd", max_length=20)),
                ("sizes", models.JSONField(default=list)),
                ("fees", models.JSONField(blank=True, null=True)),
                ("split", models.FloatField(blank=True, null=True)),
                ("phases", models.JSONField(default=list)),
                ("notes", models.JSONField(blank=True, default=list)),
                ("source", models.URLField(blank=True, max_length=300)),
                ("checked", models.DateField(blank=True, null=True)),
            ],
            options={"ordering": ["firm", "program"]},
        ),
        migrations.RunPython(load, migrations.RunPython.noop),
    ]
