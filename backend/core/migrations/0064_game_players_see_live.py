from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0063_game_lobby_seen')]
    operations = [migrations.AddField(model_name='tradinggame', name='players_see_live', field=models.BooleanField(default=False))]
